import { newBlock, type Project, type Run } from '../../shared/model'
import { csvTable, insertBatch } from './comparisonData'
import type { Destination } from './InsertionFields'
import { displayValue, summarize, type Group, type SummaryOptions } from './metricSummary'
import { captureMetric, metricText, observations } from './metricEvidence'
import type { MetricRecord } from './metricMath'

export const seeds = (group: Group) => observations(group.included, (row) => row.seed)
export const counts = (group: Group) =>
  observations(group.included, (row) => row.run.sampleCount?.toString() ?? '')

export type ReportEntry = { text: string; report: MetricRecord }
export function reportEntry(group: Group, options: SummaryOptions): ReportEntry | undefined {
  const report = captureMetric(group, options)
  if (report) return { text: metricText(report), report }
}

export function reportCSV(groups: Group[], options: SummaryOptions) {
  const table = [
    [
      '分组条件',
      '指标',
      '聚合单位',
      '聚合规则',
      '聚合值',
      '纳入次数',
      '失败次数',
      '其他排除次数',
      '实验名称',
      '记录时间',
      '状态',
      '随机种子',
      '样本数',
      '论文报告值',
      '观测值',
      '观测单位',
      '研究者解释',
      '纳入情况',
    ],
  ]
  for (const group of groups) {
    for (const row of group.rows) {
      const { run } = row
      const date = new Date(run.created)
      table.push([
        group.name,
        options.metric,
        options.unit,
        options.rule,
        group.value === undefined ? '' : displayValue(group, ''),
        String(group.included.length),
        String(group.failures),
        String(group.excluded),
        run.name,
        Number.isFinite(+date) ? date.toISOString() : '',
        run.status ?? '已记录',
        row.seed,
        run.sampleCount?.toString() ?? '',
        run.reported ?? '',
        row.metric?.value.toString() ?? '',
        row.metric?.unit ?? '',
        run.interpretation ?? '',
        row.reason || '纳入',
      ])
    }
  }
  return csvTable(table)
}

export function insertReport(project: Project, target: Destination, entries: ReportEntry[]) {
  const draft = project.drafts.find((d) => d.id === target.id)
  const index = draft?.blocks.findIndex((b) => b.id === target.after && b.text === target.baseline) ?? -1
  if (!draft || index < 0 || !entries.length) return false
  const current = new Map(project.runs.map((r) => [r.id, r]))
  const selected = new Set<string>()
  for (const { text, report } of entries) {
    if (!text.trim() || !report.rows.length) return false
    const runs: Run[] = []
    const excluded = new Set<string>()
    for (const row of report.rows) {
      const run = current.get(row.id)
      if (!run || selected.has(row.id)) return false
      selected.add(row.id)
      runs.push(run)
      if (row.reason === '手动排除') excluded.add(row.id)
    }
    const options = { ...report, excluded }
    const groups = summarize(runs, options)
    if (groups.length !== 1 || JSON.stringify(captureMetric(groups[0], options)) !== JSON.stringify(report))
      return false
  }
  const blocks = entries.map((entry) => ({
    ...newBlock(entry.text.trim()),
    runIds: entry.report.rows.filter((r) => !r.reason).map((r) => r.id),
    metricSummary: structuredClone(entry.report),
  }))
  insertBatch(project, draft, target.after, index, blocks)
  return true
}
