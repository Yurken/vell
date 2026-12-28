import { newBlock, type Project, type Run } from '../../shared/model'
import { csvTable, insertBatch } from './comparisonData'
import type { Destination } from './InsertionFields'
import { displayValue, type Group, type Observation, type SummaryOptions } from './metricSummary'

function observations(group: Group, get: (item: Observation) => string) {
  const values = group.included.map(get)
  return values.some(Boolean) ? values.map((v) => v || '未记').join('、') : '未记录'
}
export const seeds = (group: Group) => observations(group, (row) => row.seed)
export const counts = (group: Group) => observations(group, (row) => row.run.sampleCount?.toString() ?? '')

function notes(group: Group, key: 'reported' | 'interpretation') {
  const values = new Set(group.included.map((row) => row.run[key]?.trim()).filter(Boolean))
  return [...values].join('、')
}

export function paragraph(group: Group, options: SummaryOptions) {
  if (group.value === undefined) return ''
  const conditions = [
    options.rule,
    '纳入 ' + group.included.length + '/' + group.rows.length + ' 次',
    '失败 ' + group.failures + ' 次',
    '另排除 ' + group.excluded + ' 次',
    '每次样本数 ' + counts(group),
    '随机种子 ' + seeds(group),
  ]
  const reported = notes(group, 'reported')
  const interpretation = notes(group, 'interpretation')
  return [
    group.name +
      '，' +
      options.metric +
      ' 为 ' +
      displayValue(group, options.unit) +
      '（' +
      conditions.join('，') +
      '）。',
    reported && '论文报告值为“' + reported + '”。',
    interpretation && '研究者解释为“' + interpretation + '”。',
  ].join('')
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

export type ReportEntry = { rows: Run[]; text: string }
export function insertReport(project: Project, target: Destination, entries: ReportEntry[]) {
  const draft = project.drafts.find((d) => d.id === target.id)
  const index = draft?.blocks.findIndex((b) => b.id === target.after && b.text === target.baseline) ?? -1
  if (!draft || index < 0 || !entries.length) return false
  const current = new Map(project.runs.map((r) => [r.id, r]))
  const selected = new Set<string>()
  for (const entry of entries) {
    if (!entry.text.trim() || !entry.rows.length) return false
    for (const run of entry.rows) {
      if (selected.has(run.id) || JSON.stringify(run) !== JSON.stringify(current.get(run.id))) return false
      selected.add(run.id)
    }
  }
  const blocks = entries.map((entry) => ({
    ...newBlock(entry.text.trim()),
    runIds: entry.rows.map((r) => r.id),
  }))
  insertBatch(project, draft, target.after, index, blocks)
  return true
}
