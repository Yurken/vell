import type { Run } from '../../shared/model'
import { missingResult } from './comparisonData'
import { fieldKey, fieldNames, statusOf } from './runMetadata'
import {
  defaultSheetColumns,
  runColumns,
  inputRow,
  type ColumnRole,
  type RunInput,
  type RunSheet,
} from './shared'

export const columnLabels: Record<ColumnRole, string> = {
  name: '实验名称',
  result: '观测结果',
  config: '参数',
  ...fieldNames,
  raw: '仅存入原日志',
}
export const initialRoles = (sheet: RunSheet) => {
  const { nameIndex, resultIndices } = defaultSheetColumns(sheet.headers)
  return runColumns(sheet.headers, nameIndex, resultIndices)
}
export function columnIssue(roles: ColumnRole[], headers: string[] = []) {
  const conflict = roles.find(
    (role, i) => !['result', 'config', 'raw'].includes(role) && roles.indexOf(role) !== i,
  )
  if (conflict) return '多列指定为“' + columnLabels[conflict] + '”，请只保留一列。'
  const originals = headers.map(fieldKey)
  for (const key of ['status', 'failure'] as const) {
    if (originals.includes(key) && !roles.includes(key))
      return '请保留“' + fieldNames[key] + '”列，避免混入未完成的运行。'
  }
  if (
    roles.some(
      (role, i) =>
        role === 'result' && ['status', 'failure', 'reported', 'interpretation'].includes(originals[i] ?? ''),
    )
  )
    return '状态、失败原因、报告值和解释不能作为观测结果。'
  if (roles.every((role) => role === 'raw')) return '请至少指定一个字段。'
  return ''
}

export type BatchDefaults = { group: string; unit: string }
export type ReviewedRow = {
  index: number
  values: string[]
  input: RunInput
  error: string
  notice: string
  duplicate: boolean
  fixed: boolean
}

function conflict(row: string[], roles: ColumnRole[], input: RunInput) {
  if (row.length !== roles.length) return '列数与表头不一致'
  if (!row.some((v, i) => v && roles[i] !== 'raw')) return '未填写有效字段'
  const status = row[roles.indexOf('status')]
  if (status && !statusOf(status)) return '状态不明'
  if (input.failure && input.status !== '失败') return '失败原因与状态冲突'
  if (row[roles.indexOf('sampleCount')] && !input.sampleCount) return '样本数应为正整数'
  return ''
}

export const runSignature = (item: RunInput) =>
  JSON.stringify([
    item.name.trim(),
    item.config.trim(),
    item.result.trim(),
    item.status ?? '已记录',
    item.group,
    item.seed,
    item.sampleCount,
    item.unit,
    item.reported,
    item.failure,
    item.interpretation,
    item.repository,
    item.revision,
    item.dataVersion,
    item.environment,
    item.codeSnapshotId,
  ])

export function reviewSheet(
  sheet: RunSheet,
  roles: ColumnRole[],
  runs: Run[],
  fixes: Map<number, string[]>,
  defaults: BatchDefaults,
): ReviewedRow[] {
  const stored = new Set(runs.map(runSignature))
  const names = new Set(runs.map((r) => r.name.trim()))
  const seen = new Set<string>()
  return sheet.rows.map((original, index) => {
    const values = fixes.get(index) ?? original
    const input = inputRow(sheet, roles, values, index)
    const error = conflict(values, roles, input)
    if (!input.group && defaults.group.trim()) input.group = defaults.group.trim()
    if (!input.unit && defaults.unit.trim()) input.unit = defaults.unit.trim()
    const notes: string[] = []
    if (roles.includes('name') && !values[roles.indexOf('name')]) notes.push('按序号命名')
    if (roles.includes('status') && !values[roles.indexOf('status')] && !input.failure) {
      input.status = '计划中'
      notes.push('缺少状态，按计划保留')
    }
    const results = values.filter((v, i) => roles[i] === 'result' && v)
    if (results.some(missingResult)) {
      notes.push('缺失值不计入观测')
      const cleaned = values.map((v, i) => (roles[i] === 'result' && missingResult(v) ? '' : v))
      input.result = inputRow(sheet, roles, cleaned, index).result
    }
    if (!input.result && !input.status) input.status = '计划中'
    if (input.status === '失败') notes.push('失败')
    else if (input.status === '计划中') notes.push('尚未完成')
    else if (!input.result) notes.push('未记录结果')
    const signature = runSignature(input)
    const duplicate = stored.has(signature) || seen.has(signature)
    if (duplicate) notes.unshift(stored.has(signature) ? '项目中已有相同记录' : '表内重复')
    else if (names.has(input.name.trim())) notes.push('同名，另存为新记录')
    if (!error) {
      seen.add(signature)
      names.add(input.name.trim())
    }
    return { index, values, input, error, notice: notes.join(' · '), duplicate, fixed: fixes.has(index) }
  })
}
