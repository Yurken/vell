import { parseDelimited, tableColumns } from '../../shared/delimited'
import type { Run } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { metricValues } from '../experiments/shared'

export const plotBytes = 512 * 1024
export const plotRows = 5000
export const plotColumns = tableColumns
export const plotSeriesLimit = 6

export type PlotTable = { headers: string[]; rows: string[][]; numeric: string[] }
export type PlotKind = 'line' | 'bar' | 'scatter' | 'box' | 'histogram'
export type PlotMapping = {
  kind: PlotKind
  x: string
  ys: string[]
  error?: string
  logX?: boolean
  logY?: boolean
}
export type PlotSeries = { name: string; values: (number | null)[]; errors?: (number | null)[] }
export type PlotData = {
  x: (number | string)[]
  numericX: boolean
  series: PlotSeries[]
  missing: number
}

// Inspect only the header, ignoring tabs and line breaks inside quoted cells.
function separator(text: string) {
  let quoted = false
  for (const char of text.replace(/^\uFEFF?(?: *[\r\n])*/, '')) {
    if (char === '"') quoted = !quoted
    if (quoted) continue
    if (char === '\t') return '\t'
    if (char === '\r' || char === '\n') break
  }
  return ','
}

function checkSize(text: string) {
  if (text.length > plotBytes || new Blob([text]).size > plotBytes)
    throw new Error('绘图数据超过 512 KiB，请减少行数或列数。')
}

// null is a missing observation, undefined is an invalid numeric cell.
function observation(text: string) {
  if (/^(?:|[-—–]+|n\/?a|nan|none|null|未记录|未测|缺失)$/i.test(text)) return null
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return
  const number = Number(text)
  if (!Number.isFinite(number) || (number === 0 && /[1-9]/.test(text.split(/e/i, 1)[0]))) return
  return number
}

export function parsePlotTable(text: string): PlotTable {
  checkSize(text)
  if (text.includes('\0') || text.includes('\uFFFD')) throw new Error('请将表格另存为 UTF-8 文本后重试。')
  const { headers, rows } = parseDelimited(text, separator(text), plotRows, true)
  const bad = rows.findIndex((row) => row.length !== headers.length)
  if (bad >= 0) throw new Error(`第 ${bad + 1} 条数据的列数与表头不一致。`)
  const numeric = headers.filter((_, index) => {
    let measured = false
    for (const row of rows) {
      const value = observation(row[index])
      if (value === undefined) return false
      if (value !== null) measured = true
    }
    return measured
  })
  return { headers, rows, numeric }
}

export function plotData(table: PlotTable, options: PlotMapping): PlotData {
  const { headers, rows, numeric } = table
  const { kind, x, ys, error, logX, logY } = options
  const distribution = kind === 'box' || kind === 'histogram'
  if (!ys.length || ys.length > plotSeriesLimit || new Set(ys).size !== ys.length)
    throw new Error(`请选择 1 至 ${plotSeriesLimit} 个不同的数值列。`)
  if (kind === 'histogram' && ys.length !== 1) throw new Error('直方图仅支持一个数值列。')
  if (error && (distribution || ys.length !== 1)) throw new Error('误差线仅支持单个数据系列。')
  if (error && (ys.includes(error) || error === x)) throw new Error('请单独选择误差列。')
  if (logY && (kind === 'bar' || kind === 'histogram')) throw new Error('柱状图和直方图的纵轴需从零开始。')

  const xIndex = headers.indexOf(x)
  const numericX = !distribution && kind !== 'bar' && numeric.includes(x)
  if (!distribution && xIndex < 0) throw new Error('请选择横轴列。')
  if (!distribution && ys.includes(x)) throw new Error('横轴与纵轴请选择不同的列。')
  if (logX && !numericX) throw new Error('对数横轴需要数值列。')
  const positions = distribution
    ? []
    : rows.map((row, i) => {
        const label = row[xIndex]
        if (!label) throw new Error(`第 ${i + 1} 条数据缺少横轴值。`)
        if (!numericX && kind !== 'scatter') return label
        const value = observation(label)
        if (value == null) throw new Error(`第 ${i + 1} 条数据的横轴值需为有效数值。`)
        if (logX && value <= 0) throw new Error('对数横轴的数值须大于零。')
        return value
      })

  function valuesOf(name: string) {
    const index = headers.indexOf(name)
    if (index < 0) throw new Error(`找不到“${name}”列，请重新选择。`)
    return rows.map((row, i) => {
      const value = observation(row[index])
      if (value === undefined) throw new Error(`第 ${i + 1} 条数据的“${name}”不是有效数值。`)
      return value
    })
  }
  let missing = 0
  const series = ys.map((name): PlotSeries => {
    const values = valuesOf(name)
    if (values.every((v) => v === null)) throw new Error(`“${name}”列没有有效数值。`)
    const errors = error ? valuesOf(error) : undefined
    values.forEach((value, i) => {
      const delta = errors?.[i] ?? 0
      if (delta < 0 || (errors?.[i] === null && value !== null))
        throw new Error(`第 ${i + 1} 条数据的误差须为非负数。`)
      if (value === null) {
        missing++
        return
      }
      if (!Number.isFinite(value - delta) || !Number.isFinite(value + delta))
        throw new Error(`第 ${i + 1} 条数据的误差范围过大。`)
      if (logY && value - delta <= 0) throw new Error('对数纵轴的数值与误差下界均须大于零。')
    })
    return errors ? { name, values, errors } : { name, values }
  })
  return { x: positions, numericX, series, missing }
}

function tsvCell(text: string) {
  return /[\t\r\n"]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}

// Snapshot only measured results. Different units never share a column.
export function runPlotText(runs: Run[], metric?: string): string {
  const labels = new Map<string, string>()
  const used = new Set(['实验名称'])
  const rows: { name: string; readings: Map<string, string> }[] = []
  for (const run of runs) {
    if (!hasResult(run)) continue
    const readings = new Map<string, string>()
    for (const [name, { unit, label }] of metricValues(run.result, run.unit)) {
      if (metric !== undefined && name !== metric) continue
      const key = JSON.stringify([name, unit])
      if (!labels.has(key)) {
        const base = unit ? `${name} (${unit})` : name
        let header = base
        for (let i = 2; used.has(header); i++) header = `${base} [${i}]`
        if (header.length > 120) throw new Error('实验指标名与单位合计超过 120 字，请先缩短。')
        used.add(header)
        labels.set(key, header)
        if (labels.size >= plotColumns) throw new Error('实验指标超过 63 列，请先勾选部分实验。')
      }
      readings.set(key, unit ? label.slice(0, -unit.length) : label)
    }
    if (readings.size) rows.push({ name: run.name, readings })
    if (rows.length > plotRows) throw new Error('实验超过 5000 条，请先勾选部分实验。')
  }
  if (!rows.length) throw new Error('所选实验没有已记录的数值指标。')
  const keys = [...labels.keys()]
  const lines = [['实验名称', ...labels.values()].map(tsvCell).join('\t')]
  for (const row of rows)
    lines.push([tsvCell(row.name), ...keys.map((key) => row.readings.get(key) ?? '')].join('\t'))
  const text = lines.join('\n')
  checkSize(text)
  return text
}
