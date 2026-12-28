import { isMetadata, metadata, validStatus } from './runMetadata'
import { hasResult } from './comparisonData'
import type { Project, Run } from '../../shared/model'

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

export function defaultSheetColumns(headers: string[]) {
  return {
    nameIndex: headers.findIndex((h) => nameField.test(h)),
    resultIndices: headers.flatMap((h, i) => (resultField.test(h) && !isMetadata(h) ? [i] : [])),
  }
}

// Preserve original row text, including quoting and embedded line breaks, for the run log.
export function parseRunSheet(filename: string, text: string): RunSheet {
  const value = text.replace(/^\uFEFF/, '')
  const delimiter = /\.tsv$/i.test(filename) ? '\t' : ','
  const rows: string[][] = [],
    original: string[] = []
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false,
    begin = 0
  for (let i = 0; i <= value.length; i++) {
    const c = value[i] ?? '\n'
    if (quoted) {
      if (c !== '"') field += c
      else if (value[i + 1] === '"') {
        field += c
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === delimiter || c === '\n' || c === '\r') {
      row.push(field.trim())
      if (row.length > 64) throw new Error('表格超过 64 列，请只保留需要对比的字段。')
      field = ''
      closed = false
      if (c !== delimiter) {
        if (row.some(Boolean)) {
          rows.push(row)
          original.push(value.slice(begin, i))
          if (rows.length > 501) throw new Error('单次最多导入 500 条记录。')
        }
        if (c === '\r' && value[i + 1] === '\n') i++
        row = []
        begin = i + 1
      }
    } else if (closed) {
      if (c !== ' ' && c !== '\t') throw new Error('引号后存在无效字符，请检查表格格式。')
    } else if (c === '"' && !field) quoted = true
    else field += c
  }
  if (quoted) throw new Error('引号未闭合，请检查表格格式。')
  const headers = rows.shift()
  if (!headers || !rows.length) throw new Error('需要表头和至少一行实验记录。')
  if (headers.some((h) => !h || h.length > 120) || new Set(headers).size !== headers.length) {
    throw new Error('列名应唯一且不能为空，最长 120 字。')
  }
  const badRow = rows.findIndex((r) => r.length !== headers.length)
  if (badRow >= 0) throw new Error(`第 ${badRow + 1} 条记录的列数与表头不一致。`)
  const badStatus = rows.findIndex((row) => !validStatus(headers, row))
  if (badStatus >= 0)
    throw new Error('第 ' + (badStatus + 1) + ' 条运行状态不明，请改为已记录、计划中或失败。')
  return { filename, headers, rows, original }
}

export function runInputs(sheet: RunSheet, nameIndex: number, resultIndices: number[]): RunInput[] {
  const { filename, rows, headers, original } = sheet
  const result = new Set(resultIndices.filter((i) => i !== nameIndex))
  return rows.map((row, i) => {
    const list = (metrics: boolean) =>
      headers
        .flatMap((key, j) =>
          j !== nameIndex && !isMetadata(key) && row[j] && result.has(j) === metrics
            ? [key + ' = ' + row[j]]
            : [],
        )
        .join('\n')
    return {
      ...metadata(headers, row),
      ...(sheet.codeSnapshotId && { codeSnapshotId: sheet.codeSnapshotId }),
      name: row[nameIndex] || filename.replace(/\.[^.]+$/, '') + ' #' + (i + 1),
      config: list(false),
      result: list(true),
      log: filename + '\n' + original[0] + '\n' + original[i + 1],
    }
  })
}

export function linkedRun(project: Project, runId: string) {
  const refers = (b: { runId?: string; runIds?: string[] }) => b.runId === runId || b.runIds?.includes(runId)
  return (
    project.runs.some((r) => r.previousId === runId) ||
    project.drafts.some((d) => d.blocks.some(refers) || d.versions.some((v) => v.blocks.some(refers))) ||
    project.submissions.some(
      (s) => s.comments.some((c) => c.runId === runId) || s.snapshot?.blocks.some(refers),
    )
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
