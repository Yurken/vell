import { observations } from '../experiments/metricEvidence'
import { displayValue, type MetricRecord, type MetricRow } from '../experiments/metricMath'
import { validMetricSummary } from '../experiments/metricValidation'

export type MetricReplyOptions = { calculation: boolean; samples: boolean }

const detailBudget = 64 * 1024
const weighted = '按样本数加权平均'

// These are the only free-text fields in a reply. Allow notation such as F1@10,
// R² and mg/kg, but not paths, links, assignments or hidden line breaks.
function validLabels(metric: string, unit: string) {
  if (typeof metric !== 'string' || typeof unit !== 'string') return false
  if (!metric.trim() || metric.length > 160 || unit.length > 40 || unit !== unit.trim()) return false
  const label = metric.normalize('NFKC')
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\\/:=<>]|(?:^|\s)~|\.\./u.test(label)) return false
  const suffix = unit.normalize('NFKC')
  if (/(?:^|\/)(?:users?|home|private|tmp|var|logs?|files?|config|secrets?|documents?)\//i.test(suffix))
    return false
  return !suffix || /^[\p{L}\p{N}µ°%‰×·^()⁻− -]+(?:\/[\p{L}\p{N}µ°%‰×·^()⁻− -]+)*$/u.test(suffix)
}

function readings(report: MetricRecord) {
  if (!report || !validLabels(report.metric, report.unit) || !Array.isArray(report.rows)) return
  const rows: MetricRow[] = []
  for (const row of report.rows) {
    if (!row || typeof row.id !== 'string' || !row.id.trim()) return
    if (row.reason === '') rows.push(row)
  }
  // Reuse the same eligibility, unit, weighting and exact recomputation checks as a restored manuscript.
  if (!rows.length || !validMetricSummary(report)) return
  return rows
}

function outcome(report: MetricRecord) {
  const formatted = displayValue(report, '')
  const value = Number.isFinite(Number(formatted)) ? formatted : String(report.value)
  return { value: value + report.unit, approximate: Number(value) !== report.value }
}

function calculation(report: MetricRecord, rows: MetricRow[], result: string) {
  const raw = rows.map((row) => String(row.reading!.value) + report.unit)
  const operands = raw.map((value) => (value.startsWith('-') ? '(' + value + ')' : value))
  switch (report.rule) {
    case '按样本数加权平均': {
      const terms = operands.map((value, i) => value + ' × ' + rows[i].sampleCount)
      return '(' + terms.join(' + ') + ') ÷ (' + rows.map((row) => row.sampleCount).join(' + ') + ')' + result
    }
    case '算术平均':
      return '(' + operands.join(' + ') + ') ÷ ' + rows.length + result
    case '中位数': {
      const mid = Math.floor(rows.length / 2)
      const step =
        rows.length % 2
          ? '第 ' + (mid + 1) + ' 项' + result
          : '(' + operands[mid - 1] + ' + ' + operands[mid] + ') ÷ 2' + result
      return '按升序排列为 ' + raw.join('、') + '，' + step
    }
    case '最大值':
    case '最小值':
      return (report.rule === '最大值' ? 'max(' : 'min(') + raw.join(', ') + ')' + result
  }
}

export function metricReplyText(report: MetricRecord, options: MetricReplyOptions): string {
  const rows = readings(report)
  if (!rows) return ''
  const { value, approximate } = outcome(report)
  const metric = report.metric.trim()
  const name = /[\p{Script=Latin}\p{N}]$/u.test(metric) ? metric + ' ' : metric
  const summary =
    name + (approximate ? '约为 ' : '为 ') + value + '（' + report.rule + '，纳入 ' + rows.length + ' 次）。'
  if (!options.calculation && !options.samples) return summary

  // Each expanded row needs at least one number and a separator. Bound allocations
  // before sorting and joining, then check the actual UTF-8 size of the complete reply.
  if (rows.length * 3 > detailBudget) return ''
  const lines = [summary]
  if (options.calculation) {
    if (report.rule === '中位数') rows.sort((a, b) => a.reading!.value - b.reading!.value)
    const result = (approximate ? ' ≈ ' : ' = ') + value + '。'
    lines.push(calculation(report, rows, result))
  }
  if (options.samples && !(options.calculation && report.rule === weighted)) {
    const counts = observations(rows, (row) => {
      const n = row.sampleCount
      return n !== undefined && Number.isSafeInteger(n) && n > 0 ? String(n) : '未记录'
    })
    lines.push('每次样本数为 ' + counts + '。')
  }
  const text = lines.join('\n')
  return new TextEncoder().encode(text).byteLength <= detailBudget ? text : ''
}

export function canExpandMetric(
  report: MetricRecord,
  options: MetricReplyOptions = { calculation: true, samples: true },
) {
  return !!metricReplyText(report, options)
}

function detailsShown(lines: string[]) {
  const shown = new Set(lines)
  for (const line of lines) {
    // The denominator of an expanded weighted mean already discloses every sample size.
    const weights = line.match(/\) ÷ \((\d+(?: \+ \d+)*)\) [=≈] /)?.[1]
    if (weights) shown.add('每次样本数为 ' + weights.replaceAll(' + ', '、') + '。')
  }
  return shown
}

export function appendMetricReply(reply: string, text: string): string {
  const piece = text.trim().replace(/\r\n/g, '\n')
  if (!piece) return reply
  const [heading, ...details] = piece.split('\n')
  const requested = detailsShown(details)
  const blocks = reply
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n[ \t]*\n+/)
  let more: string[] | undefined
  for (const [i, block] of blocks.entries()) {
    const [title, ...lines] = block.split('\n').map((line) => line.trimEnd())
    if (title !== heading) continue
    const shown = detailsShown(lines)
    if (details.every((line) => shown.has(line))) return reply
    // Extend a matching last paragraph only if the new preview also confirms
    // its existing details. Different groups can have an identical headline.
    if (
      i === blocks.length - 1 &&
      !/\n(?:[ \t]*\r?\n\s*|[ \t]+)$/.test(reply) &&
      lines.every((line) => requested.has(line))
    )
      more = details.filter((line) => !shown.has(line))
  }
  const newline = reply.includes('\r\n') ? '\r\n' : '\n'
  const gap = more ? 1 : 2
  const trailing = !reply || reply.endsWith(newline + newline) ? 2 : reply.endsWith(newline) ? 1 : 0
  return (
    reply +
    newline.repeat(Math.max(0, gap - trailing)) +
    (more?.join(newline) ?? piece.replaceAll('\n', newline))
  )
}
