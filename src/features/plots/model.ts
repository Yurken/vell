import { uid, type Project, type Run } from '../../shared/model'
import { canvasSizeError, canvasWidth, edgeLimit, nodeLimit, type Diagram } from './diagram'
import {
  parsePlotTable,
  plotData,
  plotSeriesLimit,
  runPlotText,
  type PlotKind,
  type PlotMapping,
  type PlotTable,
} from './data'
import { isDistribution, kinds, maxLabel, maxPlots, projectBytes, type palettes } from './options'

export type ScientificPlot = PlotMapping & {
  id: string
  name: string
  updated: number
  text: string
  source: string
  title: string
  xLabel: string
  yLabel: string
  palette: keyof typeof palettes
  width: 85 | 180
  ratio: '4:3' | '3:2' | '16:9'
  font: 'sans' | 'serif'
  grid: boolean
  legend: boolean
  markers: boolean
  fit: boolean
  bins: number
}

export function axisLabels(plot: ScientificPlot) {
  const { kind, x, ys } = plot
  return {
    x: kind === 'box' ? '' : kind === 'histogram' ? ys[0] : x,
    y: kind === 'histogram' ? '频数' : kind !== 'box' && ys.length === 1 ? ys[0] : '',
  }
}

// Keep valid user choices when changing the chart type or replacing the table.
export function remap(table: PlotTable, kind: PlotKind, before?: ScientificPlot): PlotMapping {
  const { headers, numeric } = table
  const distribution = isDistribution(kind)
  const positional = kind === 'scatter' || kind === 'line'
  const possibleX = kind === 'scatter' ? numeric : headers
  const x = before && possibleX.includes(before.x) ? before.x : (possibleX[0] ?? '')
  const available = numeric.filter((column) => distribution || column !== x)
  const previous = before?.ys.filter((column) => available.includes(column)) ?? []
  const ys = (previous.length ? previous : available.slice(0, 1)).slice(
    0,
    kind === 'histogram' ? 1 : undefined,
  )
  const error =
    !distribution &&
    ys.length === 1 &&
    before?.error &&
    available.includes(before.error) &&
    !ys.includes(before.error)
      ? before.error
      : undefined
  return {
    kind,
    x,
    ys,
    error,
    logX: !!before?.logX && positional && numeric.includes(x),
    logY: !!before?.logY && kind !== 'bar' && kind !== 'histogram',
  }
}

// Keep the UTF-16 length bound without splitting a character in a saved name.
function shortLabel(text: string, limit = maxLabel) {
  return text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '')
}

export function createPlot(
  name: string,
  text: string,
  source: string,
  before?: ScientificPlot,
): ScientificPlot {
  const table = parsePlotTable(text)
  if (!table.numeric.length) throw new Error('需要至少一列有效数值。请将单位写在表头，缺失值留空。')
  const inferred = table.numeric.includes(table.headers[0])
    ? table.numeric.length > 1
      ? 'line'
      : 'histogram'
    : 'bar'
  const mapping = remap(table, before?.kind ?? inferred, before)
  if (!before) {
    try {
      plotData(table, mapping)
    } catch {
      // Columns of unequal sample sizes can have missing values even in column one.
      mapping.kind = 'box'
      mapping.ys = table.numeric.slice(0, plotSeriesLimit)
    }
  }
  return {
    title: '',
    xLabel: '',
    yLabel: '',
    palette: '蓝橙',
    width: 85,
    ratio: '3:2',
    font: 'sans',
    grid: true,
    legend: true,
    markers: true,
    fit: false,
    bins: 0,
    ...before,
    ...mapping,
    id: before?.id ?? uid(),
    name: shortLabel(name.trim()) || '未命名图',
    source: shortLabel(source),
    updated: Date.now(),
    text,
  }
}

export function createComparisonPlot(runs: Run[], metric: string) {
  const plot = createPlot(metric + ' 对比', runPlotText(runs, metric), '实验对比快照')
  return { ...plot, kind: 'bar' as const }
}

export function plotRequest(plot: ScientificPlot, table: PlotTable) {
  const columns = [
    ...(isDistribution(plot.kind) ? [] : [plot.x]),
    ...plot.ys,
    ...(plot.error ? [plot.error] : []),
  ]
  const indices = columns.map((name) => table.headers.indexOf(name))
  const text = JSON.stringify({
    图形: kinds[plot.kind],
    标题: plot.title,
    对数轴: [plot.logX && 'X', plot.logY && 'Y'].filter(Boolean),
    绝对误差列: plot.error,
    列名: columns,
    数据: table.rows.map((row) => indices.map((i) => row[i])),
  })
  return {
    prompt:
      '请核对这张图的坐标、单位和数据，概括主要趋势并拟一段论文图注。留意缺失值，勿推断未提供的误差类型或统计显著性。',
    materials: [{ label: '绘图 · ' + plot.name, text }],
  }
}

export type ResearchFigure = ScientificPlot | Diagram

export function figureBytes(plots: ResearchFigure[]) {
  return plots.reduce(
    (bytes, plot) =>
      bytes +
      (plot.kind === 'diagram'
        ? plot.nodes.reduce(
            (sum, n) =>
              sum + (n.src?.length ?? 0) + (n.points ? JSON.stringify(n.points).length : 0) +
              (n.graphic?.contours ? JSON.stringify(n.graphic.contours).length : 0),
            0,
          )
        : new Blob([plot.text]).size),
    0,
  )
}

export function checkPlotLimit(p: Project, plot: ResearchFigure) {
  if (plot.kind === 'diagram' && (plot.nodes.length > nodeLimit || plot.edges.length > edgeLimit))
    throw Error('单张画布最多放置 ' + nodeLimit + ' 个元素和 ' + edgeLimit + ' 条连线。')
  if (plot.kind === 'diagram') {
    const error = canvasSizeError(plot, canvasWidth(plot), plot.height)
    if (error) throw Error(error)
  }
  const others = (p.plots ?? []).filter((item) => item.id !== plot.id)
  if (others.length >= maxPlots) throw new Error('每个项目最多保存 100 张图。')
  if (figureBytes([plot, ...others]) > projectBytes)
    throw new Error('项目绘图数据合计超过 8 MiB，请减少图片、笔迹或表格数据。')
}

export function addPlot(p: Project, plot: ResearchFigure) {
  const previous = p.plots ?? []
  if (previous.some((item) => item.id === plot.id)) return
  let name = plot.name
  const names = new Set(previous.map((item) => item.name))
  for (let i = 2; names.has(name); i++) {
    const suffix = ' (' + i + ')'
    name = shortLabel(plot.name, maxLabel - suffix.length) + suffix
  }
  p.plots = [{ ...plot, name }, ...previous]
  p.plotId = plot.id
}
