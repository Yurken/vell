export const rules = ['算术平均', '中位数', '按样本数加权平均', '最小值', '最大值'] as const
export type Rule = (typeof rules)[number]

export const exclusions = [
  '',
  '失败',
  '未运行',
  '指标缺失、重复或无效',
  '单位不符',
  '缺少有效样本数',
  '手动排除',
] as const
export type Exclusion = (typeof exclusions)[number]
export type MetricRow = {
  id: string
  name: string
  seed: string
  sampleCount?: number
  reason: Exclusion
  reading?: { value: number; unit: string }
  reported?: string
  interpretation?: string
}
export type MetricRecord = {
  metric: string
  group: string
  groupBy: string
  rule: Rule
  unit: string
  value: number
  rows: MetricRow[]
}
type DataPoint = { value: number; sampleCount?: number }

export function unsuitable(
  metric: MetricRow['reading'],
  sampleCount: number | undefined,
  options: Pick<MetricRecord, 'rule' | 'unit'>,
): Exclusion {
  if (!metric) return '指标缺失、重复或无效'
  if (metric.unit !== options.unit) return '单位不符'
  if (options.rule === '按样本数加权平均' && (!Number.isSafeInteger(sampleCount) || (sampleCount ?? 0) < 1))
    return '缺少有效样本数'
  return ''
}

// A sample size is a per-run weight, never evidence of disjoint participants.
export function aggregate(rows: DataPoint[], rule: Rule) {
  if (!rows.length) return undefined
  const numbers = rows.map((row) => row.value)
  if (rule === '最大值') return numbers.reduce((a, b) => Math.max(a, b))
  if (rule === '最小值') return numbers.reduce((a, b) => Math.min(a, b))
  if (rule === '中位数') {
    numbers.sort((a, b) => a - b)
    const mid = Math.floor(numbers.length / 2)
    return numbers.length % 2 ? numbers[mid] : numbers[mid - 1] / 2 + numbers[mid] / 2
  }
  const weights = rows.map((row) => (rule === '按样本数加权平均' ? row.sampleCount! : 1))
  const total = weights.reduce((sum, n) => sum + n, 0)
  const scale = numbers.reduce((max, n) => Math.max(max, Math.abs(n)), 0)
  if (!scale) return 0
  return (numbers.reduce((sum, n, i) => sum + (n / scale) * weights[i], 0) / total) * scale
}

export function displayValue(group: { value?: number }, unit: string) {
  if (group.value === undefined) return '—'
  return String(Number(group.value.toPrecision(10))) + unit
}
