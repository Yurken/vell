import type { Run } from '../../shared/model'
import { displayValue, type MetricRecord, type MetricRow } from './metricMath'
import { summarize, type Group, type SummaryOptions } from './metricSummary'

export function captureMetric(group: Group, options: SummaryOptions): MetricRecord | undefined {
  if (group.value === undefined || !group.included.length) return
  const { metric, unit, rule, groupBy } = options
  return {
    metric,
    unit,
    rule,
    groupBy,
    group: group.name,
    value: group.value,
    rows: group.rows.map(({ run, seed, reason, metric }) => ({
      id: run.id,
      name: run.name,
      seed,
      reason,
      ...(run.sampleCount !== undefined && { sampleCount: run.sampleCount }),
      ...(metric && { reading: { value: metric.value, unit: metric.unit } }),
      ...(!reason && run.reported?.trim() && { reported: run.reported.trim() }),
      ...(!reason && run.interpretation?.trim() && { interpretation: run.interpretation.trim() }),
    })),
  }
}

export function observations<T>(rows: T[], get: (row: T) => string) {
  const values = rows.map(get)
  return values.some(Boolean) ? values.map((v) => v || '未记').join('、') : '未记录'
}
export function metricText(report: MetricRecord) {
  const included = report.rows.filter((row) => !row.reason)
  const failures = report.rows.filter((row) => row.reason === '失败').length
  const conditions = [
    report.rule,
    '纳入 ' + included.length + '/' + report.rows.length + ' 次',
    '失败 ' + failures + ' 次',
    '另排除 ' + (report.rows.length - included.length - failures) + ' 次',
    '每次样本数 ' + observations(included, (row) => row.sampleCount?.toString() ?? ''),
    '随机种子 ' + observations(included, (row) => row.seed),
  ]
  const notes = (key: 'reported' | 'interpretation') =>
    [...new Set(included.map((row) => row[key]).filter(Boolean))].join('、')
  const reported = notes('reported'),
    interpretation = notes('interpretation')
  return [
    report.group +
      '，' +
      report.metric +
      ' 为 ' +
      displayValue(report, report.unit) +
      '（' +
      conditions.join('，') +
      '）。',
    reported && '论文报告值为“' + reported + '”。',
    interpretation && '研究者解释为“' + interpretation + '”。',
  ].join('')
}

// Compare ordered quantities, including duplicates and units. A raw measurement
// coinciding with an altered mean does not substantiate that mean.
function quantities(text: string) {
  const normalized = text
    .normalize('NFKC')
    .replaceAll('−', '-')
    .replace(/\[\s*\d+(?:\s*[,\-–]\s*\d+)*\s*\]/g, ' ')
  const numbers = normalized.match(
    /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:\s*(?:[%‰]|[a-zA-Zμ]+|毫秒|秒|分钟))?/g,
  )
  return numbers?.map((token) => token.replace(/\s/g, '')).join('|')
}
export function metricEdited(report: MetricRecord, text: string) {
  return quantities(text) !== quantities(metricText(report))
}

export function observationChanged(report: MetricRecord, row: MetricRow, current: Run) {
  const [group] = summarize([current], {
    metric: report.metric,
    unit: report.unit,
    rule: report.rule,
    groupBy: report.groupBy,
    excluded: new Set(row.reason === '手动排除' ? [row.id] : []),
  })
  const observed = group.rows[0]
  return (
    group.name !== report.group ||
    row.name !== current.name ||
    row.seed !== observed.seed ||
    row.sampleCount !== current.sampleCount ||
    row.reason !== observed.reason ||
    row.reading?.unit !== observed.metric?.unit ||
    row.reading?.value !== observed.metric?.value ||
    (!row.reason &&
      ((row.reported ?? '') !== (current.reported?.trim() ?? '') ||
        (row.interpretation ?? '') !== (current.interpretation?.trim() ?? '')))
  )
}

export function metricMaterial(report: MetricRecord) {
  const lines = report.rows.flatMap((row) =>
    row.reason || !row.reading
      ? []
      : [
          [
            row.name,
            report.metric + ' = ' + row.reading.value + row.reading.unit,
            row.sampleCount !== undefined && '样本数 ' + row.sampleCount,
            row.seed && '随机种子 ' + row.seed,
          ]
            .filter(Boolean)
            .join(' · '),
        ],
  )
  return { label: '指标汇总 · ' + report.metric, text: [metricText(report), ...lines].join('\n') }
}
