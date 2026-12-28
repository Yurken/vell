import { it, expect } from 'vitest'
import { createProject, type Run } from '../../shared/model'
import { columnIssue, initialRoles, reviewSheet } from './sheetReview'
import { linkedRun, parseRunSheet, sharedMetrics, type RunInput } from './shared'
import { retryPlan, saveRecords } from './recordChanges'
import { hasResult } from './comparisonData'

function asRun(input: RunInput): Run {
  return { ...input, id: 'a', created: 1 }
}
const defaults = { group: '备用组', unit: 'ms' }

it('逐行处理无效状态和错列，不改变原始文本，修正后保留显式的零和原始行', () => {
  const raw =
    'name,group,seed,unit,sample_count,score,status\nA,一,2,%,3,0,ok\nB,,7,,-2,12,unknown\nC,,8,,2,13\n'
  const sheet = parseRunSheet('批次.csv', raw, 'review')
  const roles = initialRoles(sheet)
  const rows = reviewSheet(sheet, roles, [], new Map(), defaults)
  expect(rows[0].input).toMatchObject({
    group: '一',
    seed: '2',
    unit: '%',
    sampleCount: 3,
    result: 'score = 0',
  })
  expect(hasResult(asRun(rows[0].input))).toBe(true)
  expect(rows[1].error).toContain('状态不明')
  expect(rows[2].error).toContain('列数')
  const fixes = new Map([
    [1, ['B', '', '7', '', '10', '12', 'ok']],
    [2, ['C', '', '8', '', '2', '13', '']],
  ])
  const valid = reviewSheet(sheet, roles, [], fixes, defaults)
  expect(valid[1].input).toMatchObject({ group: '备用组', unit: 'ms', sampleCount: 10 })
  expect(valid[1].input.log).toContain('B,,7,,-2,12,unknown')
  expect(valid[1].error).toBe('')
  expect(valid[2].input.status).toBe('计划中')
  expect(hasResult(asRun(valid[2].input))).toBe(false)
  expect(sharedMetrics([asRun(valid[0].input), asRun(valid[1].input)])).toEqual([])
})

it('分组、运行环境和版本条件可映射，报告值与无效观测不会成为实测结果', () => {
  const sheet = parseRunSheet(
    '实验.tsv',
    '名称\t论文报告值\t得分\t来源\t环境\t代码版本\t数据版本\t状态\n甲\t5\tNaN\t云端\tCPU\tv2\tv1\t已记录\n乙\t4\t0\t本机\tGPU\tv2\tv1\t失败',
  )
  const roles = initialRoles(sheet)
  roles[3] = 'group'
  expect(columnIssue([...roles, 'group'])).toContain('分组')
  const [bad, failed] = reviewSheet(sheet, roles, [], new Map(), defaults)
  expect(bad.input).toMatchObject({
    reported: '5',
    group: '云端',
    revision: 'v2',
    dataVersion: 'v1',
    environment: 'CPU',
  })
  expect(bad.notice).toContain('缺失值')
  expect(bad.input.result).toBe('')
  expect(bad.input.log).toContain('NaN')
  expect(hasResult(asRun(bad.input))).toBe(false)
  expect(failed.input.result).toContain('0')
  expect(hasResult(asRun(failed.input))).toBe(false)
})

it('同值重复默认跳过，同名异值保留新记录，批次导入不覆盖当前对比选择', () => {
  const sheet = parseRunSheet('a.csv', 'name,score\nA,1\nA,1\nA,2\nB,3')
  const roles = initialRoles(sheet)
  const rows = reviewSheet(sheet, roles, [], new Map(), defaults)
  expect(rows.map((r) => r.duplicate)).toEqual([false, true, false, false])
  expect(rows[2].notice).toContain('同名')
  const p = createProject('p')
  p.runs = [asRun(rows[0].input)]
  p.compareRuns = ['a']
  const fresh = reviewSheet(sheet, roles, p.runs, new Map(), defaults)
  expect(fresh.map((r) => r.duplicate)).toEqual([true, true, false, false])
  expect(
    saveRecords(
      p,
      fresh.filter((r) => !r.duplicate).map((r) => r.input),
    ),
  ).toBe('')
  expect(p.runs).toHaveLength(3)
  expect(p.runs[2].result).toBe('score = 1')
  expect(p.compareRuns).toEqual(['a'])
})

it('复跑沿用实验条件，舍弃实测样本、失败日志与解释，保留可回查的不可变记录', () => {
  const p = createProject('p')
  const original = asRun({
    name: '中断组',
    status: '失败',
    failure: '内存不足',
    reported: '论文数值',
    seed: '7',
    unit: '%',
    group: 'A',
    dataVersion: 'd1',
    revision: 'r1',
    config: 'x=1',
    log: 'private',
    result: 'score=99',
    sampleCount: 8,
    interpretation: '无法复现',
  })
  p.runs = [original]
  const retry = retryPlan(original)
  expect(retry).toMatchObject({
    status: '计划中',
    previousId: 'a',
    retry: true,
    log: '',
    result: '',
    group: 'A',
    unit: '%',
    seed: '7',
    reported: '论文数值',
  })
  expect(retry.failure).toBeUndefined()
  expect(retry.sampleCount).toBeUndefined()
  expect(retry.interpretation).toBeUndefined()
  expect(saveRecords(p, [retry])).toBe('')
  expect(linkedRun(p, original.id)).toBe(true)
  expect(hasResult(p.runs[0])).toBe(false)
  expect(saveRecords(p, [{ ...original, result: '覆盖' }], original)).toContain('已被引用')
  expect(original.result).toBe('score=99')
  expect(saveRecords(p, [{ ...retry, codeSnapshotId: 'missing' }])).toContain('快照')
  const stale = structuredClone(p.runs[0])
  p.runs[0].name = '已修改'
  expect(saveRecords(p, [stale], stale)).toContain('已变更')
  expect(p.runs[0].name).toBe('已修改')
})

it('映射保留状态和报告边界，时间戳及目标值不自动成为观测结果', () => {
  const sheet = parseRunSheet(
    'a.csv',
    'name,timestamp,score_target,score,reported,status\n甲,2026,80,99,70,failed',
  )
  const roles = initialRoles(sheet)
  expect(roles).toEqual(['name', 'config', 'config', 'result', 'reported', 'status'])
  const remapped = [...roles]
  remapped[5] = 'raw'
  expect(columnIssue(remapped, sheet.headers)).toContain('保留')
  roles[4] = 'result'
  expect(columnIssue(roles, sheet.headers)).toContain('不能作为观测结果')
})
