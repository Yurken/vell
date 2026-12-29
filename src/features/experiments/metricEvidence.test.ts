import { describe, it, expect } from 'vitest'
import { emptyWorkspace, newBlock, type Run } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { submittedMarkdown } from '../submission/citations'
import { reviewRequest, reviewRows } from '../writing/reviewFindings'
import { makeSnapshot, restoreDraft } from '../writing/shared'
import { restructure } from '../writing/structure'
import { metricEdited, metricText } from './metricEvidence'
import { insertReport, reportEntry } from './metricReport'
import { summarize, type SummaryOptions } from './metricSummary'
import { runUses } from './runReferences'
import { linkedRun } from './shared'

function run(id: string, value: number, extra: Partial<Run> = {}): Run {
  return {
    id,
    name: id,
    group: '基线',
    sampleCount: 30,
    unit: '%',
    seed: id.slice(1),
    result: 'accuracy = ' + value,
    created: 1,
    config: 'path=/private/data',
    log: '内部日志',
    ...extra,
  }
}
function fixture() {
  const w = emptyWorkspace()
  const p = w.projects[0]
  const d = p.drafts[0]
  p.runs = [
    run('A1', 70, { sampleCount: 10 }),
    run('A2', 90),
    run('A3', 999, { status: '失败' }),
    run('A4', 405, { unit: 'ms' }),
    run('A5', 82, { interpretation: '排除项解释' }),
  ]
  const options: SummaryOptions = {
    groupBy: 'group',
    rule: '按样本数加权平均',
    unit: '%',
    metric: 'accuracy',
    excluded: new Set(['A5']),
  }
  const entry = reportEntry(summarize(p.runs, options)[0], options)!
  const target = { id: d.id, after: d.blocks[0].id, baseline: '' }
  expect(insertReport(p, target, [entry])).toBe(true)
  const b = d.blocks[0]
  return { w, p, d, b, report: b.metricSummary!, entry }
}

describe('汇总依据与正文核对', () => {
  it('以加权结果核对，保留排除原因，模型材料仅附纳入项及权重', () => {
    const { p, b, report } = fixture()
    expect(b.runIds).toEqual(['A1', 'A2'])
    expect(report).toMatchObject({
      metric: 'accuracy',
      unit: '%',
      rule: '按样本数加权平均',
      group: '分组条件 = 基线',
    })
    expect(report.value).toBeCloseTo(85)
    expect(report.rows.map((r) => r.reason)).toEqual(['', '', '失败', '单位不符', '手动排除'])
    expect(JSON.stringify(report)).not.toMatch(/内部日志|private|999|排除项解释/)
    expect(linkedRun(p, 'A1')).toBe(true)
    expect(linkedRun(p, 'A3')).toBe(false)
    const [row] = reviewRows(p)
    expect(row).toMatchObject({ issues: [], missing: [] })
    expect(row.evidence).toHaveLength(1)
    expect(reviewRequest(row, []).materials).toHaveLength(1)
    const material = reviewRequest(row, [0]).materials[1].text
    expect(material).toContain('85%')
    expect(material).toContain('A1 · accuracy = 70% · 样本数 10')
    expect(material).toContain('A2 · accuracy = 90% · 样本数 30')
    expect(material).not.toMatch(/A3|A4|A5|999|405|82%|内部日志|private|排除项解释/)
  })
  it('即使恰好改为一次运行的读数也提示，增补引文或调整措辞不误报', () => {
    const { p, b, report } = fixture()
    const original = b.text
    b.text = original.replace('85%', '70%')
    expect(reviewRows(p)[0].issues).toContain('汇总数值或单位待核对')
    expect(reviewRows(p)[0].missing).toEqual(['70%'])
    expect(metricEdited(report, original.replace('85%', '85ms'))).toBe(true)
    expect(metricEdited(report, original.replace('10、30', '30、10'))).toBe(true)
    expect(metricEdited(report, original.replace('为', '达到') + ' [1, 2]')).toBe(false)
    b.text = original.replace('85%', '85 ％')
    expect(reviewRows(p)[0].issues).toEqual([])
  })
  it('送审和恢复副本都保留原口径，只有纳入项的变化影响核对', () => {
    const { w, p, d, b, report } = fixture()
    const copy = makeSnapshot(d, p)
    p.submissions.push({
      id: 'issue',
      draftId: d.id,
      venue: '研究季刊',
      deadline: '',
      status: '已投稿',
      comments: [],
      snapshot: copy,
    })
    expect(copy.runs?.map((r) => r.id)).toEqual(['A1', 'A2'])
    expect(runUses(p, 'A4').map((r) => [r.context, r.saved])).toEqual([
      ['汇总排除 · 单位不符', undefined],
      ['汇总排除 · 单位不符', undefined],
    ])
    expect(runUses(p, 'A1')[1].saved?.run?.result).toBe('accuracy = 70')
    p.runs[4].result = 'accuracy = 55'
    expect(reviewRows(p)[0].issues).toEqual([])
    p.runs[0].sampleCount = 40
    expect(reviewRows(p)[0].issues).toContain('纳入的实验记录已变化')
    p.runs[0].result = 'accuracy = 50'
    expect(metricText(report)).toEqual(b.text)
    expect(submittedMarkdown(copy)).toContain('85%')
    expect(submittedMarkdown(copy)).not.toMatch(/999|405|82%|50%|内部日志/)
    const saved = decodeManifest(manifest(w)).projects[0].submissions[0].snapshot!
    expect(restoreDraft(saved).blocks[0].metricSummary).toEqual(report)
    p.runs.shift()
    expect(reviewRows(p)[0].issues).toContain('实验记录缺失')
    b.text = '另一段'
    report.rows[0].name = '新名'
    expect(copy.blocks[0].text).toContain('85%')
    expect(copy.blocks[0].metricSummary?.rows[0].name).toBe('A1')
  })
  it('备份还原时复算汇总并核对纳入项、单位和权重', () => {
    for (const mutate of [
      ({ report }: ReturnType<typeof fixture>) => {
        report.value = 71
      },
      ({ report }: ReturnType<typeof fixture>) => {
        report.rows[0].sampleCount = 0
      },
      ({ report }: ReturnType<typeof fixture>) => {
        report.rows[0].reading!.unit = 'ms'
      },
      ({ report }: ReturnType<typeof fixture>) => {
        report.rows[2].id = 'A1'
      },
      ({ b }: ReturnType<typeof fixture>) => {
        b.runIds!.push('A3')
      },
    ]) {
      const state = fixture()
      mutate(state)
      expect(() => decodeManifest(manifest(state.w))).toThrow()
    }
  })
  it('插入前检查源结果，防止同一对象内容变化导致过期写入', () => {
    const { p, d, b, entry } = fixture()
    const target = { id: d.id, after: b.id, baseline: b.text }
    p.runs[0].result = 'accuracy = 91'
    expect(insertReport(p, target, [entry])).toBe(false)
    p.runs[0].result = 'accuracy = 70'
    entry.report.value = 100
    expect(insertReport(p, target, [entry])).toBe(false)
    expect(d.blocks).toHaveLength(1)
  })
  it('普通文字与汇总合并保留明细，不同计算口径不能混为同一段', () => {
    const { p, d, b, report } = fixture()
    d.blocks.unshift(newBlock('总体来看，'))
    expect(restructure(p, b.id, 'merge').error).toBeUndefined()
    expect(d.blocks[0].metricSummary).toEqual(report)
    expect(reviewRows(p)[0].issues).toEqual([])
    const other = { ...structuredClone(b), id: 'other' }
    other.metricSummary!.rule = '中位数'
    other.metricSummary!.value = 80
    other.text = metricText(other.metricSummary!)
    d.blocks.push(other)
    expect(restructure(p, other.id, 'merge').error).toContain('指标汇总不同')
    expect(d.blocks).toHaveLength(2)
  })
})
