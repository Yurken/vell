import { fieldKey, isMetadata, metadata, validStatus, type MetadataKey } from './runMetadata'
import { refersToRun } from './runReferences'
import { hasResult } from './comparisonData'
import { pendingSupplementRun } from '../submission/supplementTrack'
import type { Block, Project, Run } from '../../shared/model'
import { parseDelimited } from '../../shared/delimited'

export type RunInput = Omit<Run, 'id' | 'created'>
export type RunSheet = {
  codeSnapshotId?: string
  filename: string
  headers: string[]
  rows: string[][]
  original: string[]
}

const nameField = /^(run[ _-]?(name|id)?|id|name|实验(名称|编号)?|名称|编号|运行(名称|编号)?)$/i
const resultField =
  /^(metric|result|score|accuracy|acc|f1|precision|recall|auc|mse|mae|loss|latency|time|结果|指标|准确率|精度|召回率|得分|耗时|延迟|损失)/i

const nonMeasurement =
  /^(?:time[ _-]?(?:stamp|zone|step)|.*(?:[ _-](?:target|name|unit|goal|reported|expected|threshold)|预期值|目标值|单位|阈值)$)/i

export function defaultSheetColumns(headers: string[]) {
  return {
    nameIndex: headers.findIndex((h) => nameField.test(h)),
    resultIndices: headers.flatMap((h, i) =>
      resultField.test(h) && !nonMeasurement.test(h) && !isMetadata(h) ? [i] : [],
    ),
  }
}

// Preserve original row text, including quoting and embedded line breaks, for the run log.
export function parseRunSheet(
  filename: string,
  text: string,
  mode: 'strict' | 'review' = 'strict',
): RunSheet {
  const delimiter = /\.tsv$/i.test(filename) ? '\t' : ','
  const { headers, rows, original } = parseDelimited(text, delimiter, 500)
  if (mode === 'review') return { filename, headers, rows, original }
  const badRow = rows.findIndex((r) => r.length !== headers.length)
  if (badRow >= 0) throw new Error(`第 ${badRow + 1} 条记录的列数与表头不一致。`)
  const badStatus = rows.findIndex((row) => !validStatus(headers, row))
  if (badStatus >= 0)
    throw new Error('第 ' + (badStatus + 1) + ' 条运行状态不明，请改为已记录、计划中或失败。')
  return { filename, headers, rows, original }
}

export type ColumnRole = MetadataKey | 'name' | 'result' | 'config' | 'raw'

export function runColumns(headers: string[], nameIndex: number, resultIndices: number[]): ColumnRole[] {
  return headers.map((key, i) =>
    i === nameIndex ? 'name' : (fieldKey(key) ?? (resultIndices.includes(i) ? 'result' : 'config')),
  )
}

export function inputRow(sheet: RunSheet, columns: ColumnRole[], row: string[], i: number): RunInput {
  const { filename, headers, original } = sheet
  const list = (role: 'config' | 'result') =>
    headers
      .flatMap((key, j) =>
        row[j] && (columns[j] === role || (role === 'config' && columns[j] === 'seed'))
          ? [key + ' = ' + row[j]]
          : [],
      )
      .join('\n')
  return {
    ...metadata(columns, row),
    ...(sheet.codeSnapshotId && { codeSnapshotId: sheet.codeSnapshotId }),
    name: row[columns.indexOf('name')] || filename.replace(/\.[^.]+$/, '') + ' #' + (i + 1),
    config: list('config'),
    result: list('result'),
    log: filename + '\n' + original[0] + '\n' + original[i + 1],
  }
}

export function runInputs(sheet: RunSheet, nameIndex: number, resultIndices: number[]): RunInput[] {
  const columns = runColumns(sheet.headers, nameIndex, resultIndices)
  return sheet.rows.map((row, i) => inputRow(sheet, columns, row, i))
}

export function linkedRun(project: Project, runId: string) {
  const refers = (b: Block) => refersToRun(b, runId)
  return (
    project.runs.some((r) => r.previousId === runId) ||
    project.drafts.some((d) => d.blocks.some(refers) || d.versions.some((v) => v.blocks.some(refers))) ||
    project.submissions.some(
      (s) => s.comments.some((c) => c.runId === runId) || s.snapshot?.blocks.some(refers),
    ) ||
    pendingSupplementRun(project, runId)
  )
}

export type Numeric = { value: number; label: string; unit: string }
const metricPattern =
  /^(?:(.+?)\s*[:：=]\s*)?([-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?)\s*(%|％|[a-zμ]+|秒|毫秒|分钟)?$/i

export function metricValues(text: string, defaultUnit = ''): Map<string, Numeric> {
  const metrics = new Map<string, Numeric>(),
    seen = new Set<string>(),
    collisions = new Set<string>()
  for (const line of text.split(/[\n;；]+|[，,](?=\s*[^，,\n;；:=：]+[:=：])/)) {
    const parts = line.trim().match(metricPattern)
    const key = parts?.[1]?.trim() || line.match(/^([^:：=]+)[:：=]/)?.[1].trim() || '结果'
    if (seen.has(key)) collisions.add(key)
    seen.add(key)
    if (!parts || parts[1]?.includes(',') || !Number.isFinite(Number(parts[2]))) continue
    const name = parts[1]?.trim() || '结果'
    const unit = (parts[3] || defaultUnit.trim()).replace('％', '%')
    metrics.set(name, { value: Number(parts[2]), label: parts[2] + unit, unit })
  }
  for (const name of collisions) metrics.delete(name)
  return metrics
}

// A missing value is never a zero. Only compare explicit metrics with matching units.
export function sharedMetrics(runs: Run[]) {
  if (runs.length < 2 || !runs.every(hasResult)) return []
  const parsed = runs.map((r) => metricValues(r.result, r.unit))
  return [...parsed[0].keys()].flatMap((name) => {
    const first = parsed[0].get(name)!
    if (name === '结果' && !first.unit) return []
    if (!parsed.every((row) => row.get(name)?.unit === first.unit)) return []
    return [{ name, entries: parsed.map((row) => row.get(name)!) }]
  })
}
