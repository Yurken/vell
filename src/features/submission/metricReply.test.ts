import { expect, test } from 'vitest'
import type { Run } from '../../shared/model'
import { captureMetric } from '../experiments/metricEvidence'
import { aggregate, type MetricRecord, type Rule } from '../experiments/metricMath'
import { summarize } from '../experiments/metricSummary'
import { appendMetricReply, canExpandMetric, metricReplyText } from './metricReply'

const basic = { calculation: false, samples: false }
const calculation = { calculation: true, samples: false }
const samples = { calculation: false, samples: true }
const both = { calculation: true, samples: true }
const summary = '准确率为 85%（按样本数加权平均，纳入 2 次）。'
const formula = '(70% × 10 + 90% × 30) ÷ (10 + 30) = 85%。'

function report(rule: Rule, values: number[], counts: (number | undefined)[] = [], unit = '%'): MetricRecord {
  const rows = values.map((value, i) => ({
    id: String(i),
    name: 'private-name-' + i,
    seed: 'private-seed',
    reason: '' as const,
    reading: { value, unit },
    ...(counts[i] !== undefined ? { sampleCount: counts[i] } : {}),
  }))
  const value = aggregate(
    rows.map((r) => ({ value: r.reading.value, sampleCount: r.sampleCount })),
    rule,
  )!
  return { metric: '准确率', groupBy: 'seed', group: 'private-group', unit, rule, rows, value }
}

test('按选项披露汇总、权重或样本数，排除运行名、分组、种子、解释和被剔除的值', () => {
  const run: Run = {
    id: 'a',
    name: 'private-run',
    result: '准确率=70%',
    log: 'private-log',
    config: 'private-config',
    reported: '82%',
    interpretation: 'private-note',
    sampleCount: 10,
    seed: 'private-seed',
    group: 'private-group',
    created: 0,
  }
  const runs: Run[] = [
    run,
    { ...run, id: 'b', sampleCount: 30, result: '准确率=90%' },
    { ...run, id: 'c', status: '失败', result: '准确率=999%' },
    { ...run, id: 'd', result: '准确率=405ms' },
    { ...run, id: 'e', result: '准确率=99%' },
  ]
  const options = {
    rule: '按样本数加权平均' as const,
    metric: '准确率',
    unit: '%',
    groupBy: 'group',
    excluded: new Set(['e']),
  }
  const original = captureMetric(summarize(runs, options)[0], options)!
  const before = structuredClone(original)
  expect(canExpandMetric(original)).toBe(true)
  expect(metricReplyText(original, basic)).toBe(summary)
  expect(metricReplyText(original, samples)).toBe(summary + '\n每次样本数为 10、30。')
  expect(metricReplyText(original, calculation)).toBe(summary + '\n' + formula)
  expect(metricReplyText(original, both)).toBe(summary + '\n' + formula)
  expect(original).toEqual(before)
})

test('算术平均保留负号与原始读数，缺样本不推算，近似值明确标识', () => {
  const record = report('算术平均', [-1, 1, 1], [12, undefined, 8], 'ms')
  record.metric = 'latency'
  expect(metricReplyText(record, basic)).toBe('latency 约为 0.3333333333ms（算术平均，纳入 3 次）。')
  expect(metricReplyText(record, both)).toContain(
    '((-1ms) + 1ms + 1ms) ÷ 3 ≈ 0.3333333333ms。\n每次样本数为 12、未记录、8。',
  )
  expect(metricReplyText(record, calculation)).not.toContain('样本数')
  const precise = report('算术平均', [1.0000000000001, -1.0000000000001])
  expect(metricReplyText(precise, calculation)).toContain('(1.0000000000001% + (-1.0000000000001%)) ÷ 2 = 0%')
})

test('中位数按升序展示实测值，样本数与其顺序对应，不改动原记录', () => {
  const even = report('中位数', [32, 6, 2, 10], [3, 6, 2, 1])
  const before = structuredClone(even)
  expect(metricReplyText(even, both)).toContain(
    '按升序排列为 2%、6%、10%、32%，(6% + 10%) ÷ 2 = 8%。\n每次样本数为 2、6、1、3。',
  )
  expect(even).toEqual(before)
  expect(metricReplyText(report('中位数', [7, -2, 5], [], 'mg/kg'), calculation)).toContain(
    '按升序排列为 -2mg/kg、5mg/kg、7mg/kg，第 2 项 = 5mg/kg。',
  )
})

test('极值、无单位、单次运行与浮点上界可核对，不输出无穷大', () => {
  expect(metricReplyText(report('最小值', [-7, 8], [], ''), calculation)).toContain('min(-7, 8) = -7。')
  expect(metricReplyText(report('最大值', [2, 0]), calculation)).toContain('max(2%, 0%) = 2%。')
  expect(metricReplyText(report('中位数', [13]), calculation)).toContain('第 1 项 = 13%。')
  expect(metricReplyText(report('按样本数加权平均', [7], [3]), both)).toContain('(7% × 3) ÷ (3) = 7%。')
  const max = metricReplyText(report('算术平均', [Number.MAX_VALUE], [], ''), calculation)
  expect(max).toContain(String(Number.MAX_VALUE))
  expect(max).not.toContain('Infinity')
})

test('拒绝不能复现的数值、空数据、重复记录、异常权重、混合单位和不安全的标签', () => {
  const valid = report('按样本数加权平均', [70, 90], [10, 30])
  const changed: MetricRecord[] = [
    { ...valid, value: 86 },
    { ...valid, value: Infinity },
    { ...valid, rows: [] },
    { ...valid, rows: [valid.rows[0], valid.rows[0]] },
    report('按样本数加权平均', [8], [0]),
    report('按样本数加权平均', [8], [1.2]),
    report('算术平均', [NaN]),
    report('算术平均', [Infinity]),
    report('最小值', [4, Infinity]),
    ...[
      '',
      ' \t',
      '/private/report',
      'C:\\temp\\secret',
      'metric\npassword',
      'a\u202eb',
      'https://example.test/',
    ].map((metric) => ({ ...valid, metric })),
    ...['/private/log', 'C:\\data', 'https://a', 'ms\nsecret', '../local'].map((unit) =>
      report('最大值', [7], [], unit),
    ),
  ]
  const other = structuredClone(valid)
  other.rows[1].reading!.unit = 'ms'
  changed.push(other)
  for (const item of changed) {
    expect(metricReplyText(item, basic)).toBe('')
    expect(metricReplyText(item, both)).toBe('')
    expect(canExpandMetric(item)).toBe(false)
  }
})

test('按实际字节预算控制展开，较长实验仍可单选样本数或保留概括', () => {
  const regular = report('算术平均', Array(60).fill(83))
  expect(canExpandMetric(regular)).toBe(true)
  expect(metricReplyText(regular, calculation)).toContain('÷ 60 = 83%')
  const long = report('最大值', Array(4000).fill(0.1234567890123456), Array(4000).fill(13))
  expect(metricReplyText(long, basic)).toContain('纳入 4000 次')
  expect(canExpandMetric(long)).toBe(false)
  expect(metricReplyText(long, calculation)).toBe('')
  expect(canExpandMetric(long, samples)).toBe(true)
  expect(metricReplyText(long, samples)).toContain('每次样本数为 13、13')
})

test('追加保留手写空格、换行和旧答案，补充同一条依据后可重复确认', () => {
  const manual = '　感谢审稿人。\r\n已核对。  '
  const base = appendMetricReply(manual, summary)
  const full = summary + '\n' + formula
  expect(base).toBe(manual + '\r\n\r\n' + summary)
  expect(appendMetricReply(base, summary)).toBe(base)
  const added = appendMetricReply(base, full)
  expect(added).toBe(base + '\r\n' + formula)
  expect(appendMetricReply(added, full)).toBe(added)
  expect(appendMetricReply(added, summary)).toBe(added)
  const counts = summary + '\n每次样本数为 10、30。'
  expect(appendMetricReply(added, counts)).toBe(added)
  expect(appendMetricReply(counts, full)).toBe(counts + '\n' + formula)
  const withSpaces = appendMetricReply(summary + '   ', full)
  expect(appendMetricReply(withSpaces, full)).toBe(withSpaces)
  const updated = added + '\r\n\r\n还补充了测试。'
  expect(appendMetricReply(updated, full)).toBe(updated)
  expect(appendMetricReply(updated, '')).toBe(updated)
  expect(appendMetricReply('', full)).toBe(full)
  expect(appendMetricReply(manual + '\r\n', full)).toBe(added)
  const another = summary + '\n(80% × 5 + 90% × 5) ÷ (5 + 5) = 85%。'
  expect(appendMetricReply(full, another)).toBe(full + '\n\n' + another)
  const gap = appendMetricReply(summary + '\n\n', full)
  expect(appendMetricReply(gap, full)).toBe(gap)
})
