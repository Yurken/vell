import { missingResult } from './comparisonData'
import { fieldKey, fieldNames, metadata, statusOf } from './runMetadata'
import { defaultSheetColumns, metricValues, parseRunSheet, type RunInput } from './shared'

export const outcomeLimit = 2 * 1024 * 1024
export type OutcomeField = {
  index: number
  kind: 'metric' | 'unit' | 'seed' | 'sampleCount'
  label: string
  value: string
}
export type OutcomeRow = {
  name: string
  issue: string
  fields: OutcomeField[]
  notice?: string
}
export type OutcomeTable = { source: string; rows: OutcomeRow[] }

function role(header: string) {
  if (/^(?:(?:run|execution)[ _-]?)?(?:state|status)$|^(?:运行|执行)状态$/i.test(header)) return 'status'
  if (/^(?:error[ _-]?(?:message|reason)|错误原因|出错原因)$/i.test(header)) return 'failure'
  return fieldKey(header)
}

// Disallow annotations or expected values even for a numeric field whose
// name starts with a real indicator, e.g. accuracy_expected or F1（报告值）.
const notObserved =
  /expect|plan|forecast|predicted|desired|target|goal|threshold|reference|groundtruth|report|paper|baseline|预期|预计|预估|预设|预测|期望|计划|拟定|报告|论文|目标|阈值|基准|参考|理论/i
const notMetric =
  /^(?:(?:run|experiment|trial)?(?:id|name)|log|logs|note|notes|comment|comments|config|configuration|parameter|parameters|step|epoch|epochs|lr|learningrate|batch|batchsize|randomseed|seed|timestamp|timezone|timestep|version|参数|备注|日志|实验名称|名称|编号|运行编号|配置|批次|学习率|时间戳)$/i
const separators = /[\r\n;；，,:：=]/
function possibleMetric(header: string) {
  const key = header.normalize('NFKC').replace(/[\s_-]/g, '')
  return (
    !separators.test(header) &&
    !notObserved.test(key) &&
    !notMetric.test(key) &&
    !/(?:unit|name|单位|名称)$/i.test(key)
  )
}

function observation(value: string) {
  if (!value || missingResult(value) || separators.test(value) || notObserved.test(value)) return false
  return metricValues(value).has('结果')
}

function outcomeRows(headers: string[], rows: string[][]) {
  const roles = headers.map(role)
  const flags = headers.map((h) => /^(?:failed|planned|失败|计划中)$/i.test(h))
  const kinds = headers.map((h) =>
    /^(?:(?:value|result|metric|run)[ _-]?)?(?:kind|type|role)$|^(?:结果|指标|数据|数值)?类型$/i.test(h),
  )
  const { nameIndex } = defaultSheetColumns(headers)
  const measures = headers.map(
    (header, index) =>
      !roles[index] && !flags[index] && !kinds[index] && index !== nameIndex && possibleMetric(header),
  )
  for (const key of ['status', 'failure', 'unit', 'sampleCount', 'seed'] as const) {
    if (roles.indexOf(key) !== roles.lastIndexOf(key))
      throw new Error('多列对应“' + fieldNames[key] + '”，请只保留一列。')
  }
  return rows.map((row): OutcomeRow => {
    const name = row[nameIndex] || ''
    const blocked = (issue: string): OutcomeRow => ({ name, issue, fields: [] })
    if (row.length !== headers.length) return blocked('列数与表头不一致')
    const state = roles.indexOf('status')
    const status = state < 0 ? '已记录' : statusOf(row[state])
    if (row[roles.indexOf('failure')] || status === '失败') return blocked('运行失败')
    if (status === '计划中') return blocked('尚未完成')
    if (!status) return blocked('状态不明')
    if (row.some((v, i) => flags[i] && v && !/^(?:false|0|no|否)$/i.test(v)))
      return blocked('标记为失败或计划中')
    if (row.some((v, i) => kinds[i] && (notObserved.test(v) || /^(failed|失败)$/i.test(v))))
      return blocked('非实测记录')
    const values = metadata(roles, row)
    const fields: OutcomeField[] = []
    let notice = ''
    row.forEach((value, index) => {
      if (!value) return
      const kind = roles[index]
      if (kind === 'unit' || kind === 'seed' || kind === 'sampleCount') {
        const selected = values[kind]
        if (selected === undefined || /[\n\r]/.test(value) || missingResult(value)) {
          notice = fieldNames[kind] + '无效，已略过。'
          return
        }
        fields.push({ index, kind, label: fieldNames[kind], value: String(selected) })
      } else if (measures[index] && observation(value)) {
        fields.push({ index, kind: 'metric', label: headers[index], value })
      }
    })
    if (!fields.some((f) => f.kind === 'metric')) return blocked('没有有效实测值')
    return { name, fields, issue: '', notice }
  })
}

export function parseOutcome(text: string, filename?: string): OutcomeTable {
  if (new Blob([text]).size > outcomeLimit) throw new Error('结果表超过 2 MiB，请截取需要的记录。')
  if (text.includes('\0') || text.includes('\ufffd')) throw new Error('请将表格另存为 UTF-8 文本后重试。')
  const source =
    filename ??
    (text
      .trimStart()
      .split(/[\r\n]/, 1)[0]
      .includes('\t')
      ? '粘贴内容.tsv'
      : '粘贴内容.csv')
  if (!/\.(csv|tsv)$/i.test(source)) throw new Error('请选择 CSV 或 TSV 文件。')
  const { headers, rows } = parseRunSheet(source, text, 'review')
  return { source: filename ?? '粘贴内容', rows: outcomeRows(headers, rows) }
}

// Limit the handoff to explicit selections from this one row. The parent
// owns confirmation for replacing fields and the final save.
export function outcomePatch(row: OutcomeRow | undefined, indices: number[]): Partial<RunInput> | undefined {
  if (!row || row.issue) return
  const patch: Pick<RunInput, 'result' | 'seed' | 'unit' | 'sampleCount'> = { result: '' }
  const result: string[] = []
  for (const { index, kind, label, value } of row.fields) {
    if (!indices.includes(index)) continue
    if (kind === 'metric') result.push(label + ' = ' + value)
    else if (kind === 'sampleCount') patch.sampleCount = Number(value)
    else patch[kind] = value
  }
  if (!result.length) return
  patch.result = result.join('\n')
  return patch
}
