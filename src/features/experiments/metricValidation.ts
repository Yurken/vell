import { list, shape, number, str } from '../backup/guards'
import { aggregate, exclusions, rules, unsuitable, type MetricRecord } from './metricMath'

const row = shape(
  {
    id: (x) => typeof x === 'string' && x.length > 0,
    name: str,
    seed: str,
    reason: (x) => exclusions.some((value) => value === x),
  },
  {
    sampleCount: number,
    reading: shape({ value: number, unit: str }),
    reported: str,
    interpretation: str,
  },
)
const record = shape({
  group: str,
  groupBy: str,
  metric: str,
  unit: str,
  rule: (x) => rules.some((value) => value === x),
  value: number,
  rows: list(row),
})

// A restored summary must be reproducible from the stored observations alone.
// Never substitute a newer result, including when the live run no longer exists.
export function validMetricSummary(summary: unknown): summary is MetricRecord {
  if (!record(summary)) return false
  const report = summary as MetricRecord
  const included: { value: number; sampleCount?: number }[] = []
  const ids = new Set<string>()
  for (const row of report.rows) {
    if (ids.has(row.id)) return false
    ids.add(row.id)
    if (row.reason && (row.reported !== undefined || row.interpretation !== undefined)) return false
    if (row.reason === '失败' || row.reason === '未运行') {
      if (row.reading) return false
      continue
    }
    const issue = unsuitable(row.reading, row.sampleCount, report)
    if (issue !== (row.reason === '手动排除' ? '' : row.reason)) return false
    if (row.reason) continue
    if (!row.reading) return false
    included.push({ value: row.reading.value, sampleCount: row.sampleCount })
  }
  return aggregate(included, report.rule) === report.value
}

type MetricBlock = Partial<Record<'metricSummary' | 'runIds' | 'runId' | 'section' | 'figure', unknown>>

export function validMetricBlock(block: MetricBlock) {
  const { runIds, metricSummary } = block
  if (
    !Array.isArray(runIds) ||
    block.runId ||
    block.section ||
    block.figure ||
    !validMetricSummary(metricSummary)
  )
    return false
  let index = 0
  for (const row of metricSummary.rows) {
    if (!row.reason && runIds[index++] !== row.id) return false
  }
  return index === runIds.length
}
