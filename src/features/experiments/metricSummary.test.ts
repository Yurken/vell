import { describe, expect, it } from 'vitest'
import { emptyWorkspace, type Run } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { makeSnapshot, undo } from '../writing/shared'
import { insertReport, reportEntry, reportCSV } from './metricReport'
import { metricOptions, summarize, type SummaryOptions } from './metricSummary'
import { defaultSheetColumns, linkedRun, parseRunSheet, runInputs } from './shared'

function run(id: string, result: string, extra: Partial<Run> = {}): Run {
  return {
    id,
    name: '实验' + id,
    created: 1,
    group: 'A',
    result,
    config: 'seed=' + id,
    log: '原始日志不导出',
    repository: '/private/path',
    ...extra,
  }
}
const defaults: SummaryOptions = {
  groupBy: 'group',
  rule: '算术平均',
  metric: 'acc',
  unit: '%',
  excluded: new Set(),
}

describe('运行指标汇总', () => {
  it('状态、默认单位和实验解释从日志单列导入，未知状态需确认', () => {
    const csv =
      'name,seed,group,unit,sample_count,acc,reported,interpretation,status,failure\n' +
      'A,7,control,%,20,75,81%,待复查,completed,\nB,8,control,%,10,99,81%,异常,failed,OOM'
    const sheet = parseRunSheet('x.csv', csv)
    const { resultIndices, nameIndex } = defaultSheetColumns(sheet.headers)
    const rows = runInputs(sheet, nameIndex, resultIndices)
    expect(rows[0]).toMatchObject({
      name: 'A',
      seed: '7',
      group: 'control',
      unit: '%',
      sampleCount: 20,
      reported: '81%',
      interpretation: '待复查',
      status: '已记录',
      result: 'acc = 75',
      config: 'seed = 7',
    })
    expect(rows[1]).toMatchObject({ status: '失败', failure: 'OOM' })
    expect(() => parseRunSheet('x.csv', csv.replace('completed', 'unconfirmed'))).toThrow(/运行状态/)
  })

  it('按条件聚合，区分缺失、失败、未运行、单位冲突、重复和手动排除', () => {
    const runs = [
      run('1', 'acc=0%'),
      run('2', 'acc=4', { unit: '%' }),
      run('3', 'acc=90%', { status: '失败' }),
      run('4', 'acc=3%', { status: '计划中' }),
      run('5', 'acc=3'),
      run('6', 'acc=NaN'),
      run('7', 'acc=3%;acc=NaN'),
      run('8', 'acc=4%;acc=5%'),
      run('9', ''),
      run('10', 'acc=3%', { group: 'B' }),
      run('11', 'acc=6%'),
    ]
    expect(Array.from(metricOptions(runs).get('acc')!)).toEqual(['%', ''])
    const [a, b] = summarize(runs, { ...defaults, excluded: new Set(['11']) })
    expect(a).toMatchObject({ value: 2, failures: 1, excluded: 7 })
    expect(a.included.map((r) => r.seed)).toEqual(['1', '2'])
    expect(a.rows.map((r) => r.reason)).toContain('单位不符')
    expect(a.rows[2].metric).toBeUndefined()
    expect(b).toMatchObject({ value: 3, failures: 0, excluded: 0 })
  })

  it('按样本数加权时排除缺失样本，保留每次样本数和种子', () => {
    const runs = [
      run('1', 'acc=10%', { sampleCount: 3, reported: '15%', interpretation: '需复核' }),
      run('2', 'acc=50%', { sampleCount: 1 }),
      run('3', 'acc=90%', { reported: '未核实' }),
    ]
    const options = { ...defaults, rule: '按样本数加权平均' as const }
    const groups = summarize(runs, options)
    expect(groups[0]).toMatchObject({ value: 20, failures: 0, excluded: 1 })
    const preview = reportEntry(groups[0], options)!.text
    expect(preview).toContain('每次样本数 3、1')
    expect(preview).toContain('随机种子 1、2')
    expect(preview).toContain('15%')
    expect(preview).toContain('需复核')
    expect(preview).not.toContain('未核实')
    for (const [rule, value] of [
      ['最小值', 10],
      ['最大值', 90],
      ['中位数', 50],
    ] as const) {
      expect(summarize(runs, { ...defaults, rule })[0].value).toBe(value)
    }
    expect(summarize([runs[2]], options)[0].value).toBeUndefined()
  })

  it('可按单项参数分组，CSV 保留排除原因，防止公式执行且不带私有内容', () => {
    const runs = [
      run('1', 'acc=78%', { config: 'model=tiny', interpretation: '=formula' }),
      run('2', 'acc=101%', { config: 'model=small', status: '失败' }),
    ]
    const options = { ...defaults, groupBy: 'config:model' }
    const groups = summarize(runs, options)
    expect(groups.map((g) => g.name)).toEqual(['model = tiny', 'model = small'])
    const text = reportCSV(groups, options)
    expect(text).toContain('失败')
    expect(text).toContain("'=formula")
    expect(text).not.toMatch(/private|原始日志|101/)
    expect(reportEntry(groups[1], options)).toBeUndefined()
  })

  it('每组一段区分纳入与排除，防止过期写入，可整批撤销并回查已冻结版本', () => {
    const w = emptyWorkspace()
    const p = w.projects[0]
    p.runs = [
      run('1', 'acc=12%'),
      run('2', 'acc=10%', { status: '失败' }),
      run('3', 'acc=3%', { group: 'B' }),
    ]
    const d = p.drafts[0]
    const target = { id: d.id, after: d.blocks[0].id, baseline: '' }
    const entries = summarize(structuredClone(p.runs), defaults).map((group) => reportEntry(group, defaults)!)
    p.runs[0].group = 'C'
    expect(insertReport(p, target, entries)).toBe(false)
    p.runs[0].group = 'A'
    expect(insertReport(p, { ...target, baseline: 'changed' }, entries)).toBe(false)
    expect(insertReport(p, target, entries)).toBe(true)
    expect(d.blocks.map((b) => b.runIds)).toEqual([['1'], ['3']])
    expect(linkedRun(p, '2')).toBe(false)
    expect(d.blocks[0].metricSummary?.rows.map((row) => [row.id, row.reason])).toEqual([
      ['1', ''],
      ['2', '失败'],
    ])
    const copy = makeSnapshot(d, p)
    expect(copy.runs?.map((r) => r.id)).toEqual(['1', '3'])
    d.versions.push(copy)
    undo(d)
    expect(d.blocks).toHaveLength(1)
    expect(d.blocks[0].id).toBe(target.after)
    expect(linkedRun(p, '1')).toBe(true)
    expect(linkedRun(p, '2')).toBe(false)
    const saved = decodeManifest(manifest(w)).projects[0].drafts[0].versions[0].blocks[0]
    expect(saved.runIds).toEqual(['1'])
    expect(saved.metricSummary?.rows.map((row) => row.id)).toEqual(['1', '2'])
  })
})
