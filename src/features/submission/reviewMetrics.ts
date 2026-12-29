import type { Block, Run } from '../../shared/model'
import type { MetricRecord } from '../experiments/metricMath'
import { summarize } from '../experiments/metricSummary'
import { validMetricBlock } from '../experiments/metricValidation'

// Do not retain references to live records or unknown extension fields in review history.
export function freezeMetric(block?: Block): MetricRecord | undefined {
  if (!block?.metricSummary || !validMetricBlock(block)) return
  const { metric, group, groupBy, rule, unit, value, rows } = block.metricSummary
  return {
    metric,
    group,
    groupBy,
    rule,
    unit,
    value,
    rows: rows.map(({ id, name, seed, sampleCount, reason, reading, reported, interpretation }) => ({
      id,
      name,
      seed,
      reason,
      ...(sampleCount !== undefined && { sampleCount }),
      ...(reading && { reading: { value: reading.value, unit: reading.unit } }),
      ...(reported !== undefined && { reported }),
      ...(interpretation !== undefined && { interpretation }),
    })),
  }
}

function summaryChanged(a?: MetricRecord, b?: MetricRecord) {
  if (a === b) return false
  if (!a || !b || !Array.isArray(a.rows) || !Array.isArray(b.rows)) return true
  return (
    a.metric !== b.metric ||
    a.group !== b.group ||
    a.groupBy !== b.groupBy ||
    a.rule !== b.rule ||
    a.unit !== b.unit ||
    a.value !== b.value ||
    a.rows.length !== b.rows.length ||
    a.rows.some((row, i) => {
      const other = b.rows[i]
      return (
        !row ||
        !other ||
        row.id !== other.id ||
        row.name !== other.name ||
        row.seed !== other.seed ||
        row.sampleCount !== other.sampleCount ||
        row.reason !== other.reason ||
        row.reading?.value !== other.reading?.value ||
        row.reading?.unit !== other.reading?.unit ||
        row.reported !== other.reported ||
        row.interpretation !== other.interpretation
      )
    })
  )
}

// Compare the live readings to one another, even if an older discrepancy with
// the frozen summary has already been reviewed. Ignore logs and other metrics.
function measurementChanged(report: MetricRecord, a?: Run, b?: Run) {
  if (a === b) return false
  if (!a || !b) return true
  if (
    (a.status ?? '已记录') !== (b.status ?? '已记录') ||
    a.name !== b.name ||
    a.sampleCount !== b.sampleCount ||
    (a.reported?.trim() ?? '') !== (b.reported?.trim() ?? '') ||
    (a.interpretation?.trim() ?? '') !== (b.interpretation?.trim() ?? '')
  )
    return true
  if (
    a.result === b.result &&
    a.unit === b.unit &&
    a.seed === b.seed &&
    a.config === b.config &&
    a.group === b.group &&
    a.dataVersion === b.dataVersion &&
    a.revision === b.revision
  )
    return false
  const { metric, groupBy, rule, unit } = report
  const options = { metric, groupBy, rule, unit, excluded: new Set<string>() }
  const [before] = summarize([a], options)
  const [after] = summarize([b], options)
  const left = before.rows[0]
  const right = after.rows[0]
  return (
    before.name !== after.name ||
    left.seed !== right.seed ||
    left.reason !== right.reason ||
    left.metric?.value !== right.metric?.value ||
    left.metric?.unit !== right.metric?.unit
  )
}

function index(runs: Run[]) {
  const items = new Map<string, Run>()
  for (const run of runs) items.set(run.id, run)
  return items
}

// Build an index at most once per edit, only when a resolved comment needs it.
export function metricChanges(previous: Run[], next: Run[]) {
  let before: Map<string, Run> | undefined
  let after: Map<string, Run> | undefined
  return (old?: Block, current?: Block) => {
    const report = old?.metricSummary
    if (summaryChanged(report, current?.metricSummary)) return 'summary'
    if (!report || previous === next || !old.runIds?.length || typeof report.groupBy !== 'string') return
    before ??= index(previous)
    after ??= index(next)
    for (const id of old.runIds) {
      if (measurementChanged(report, before.get(id), after.get(id)))
        return validMetricBlock(old) ? 'measurement' : undefined
    }
  }
}
