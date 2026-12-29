import { bin, extent, mean, nice, quantileSorted, sum, ticks } from 'd3-array'
import { plotData, type PlotSeries, type PlotTable } from './data'
import type { ScientificPlot } from './model'

const rangeError = '数值范围超出绘图精度，请换算单位或调整数据。'

function limits(values: number[]) {
  const [min, max] = extent(values)
  if (min === undefined || max === undefined || !Number.isFinite(max - min)) throw Error(rangeError)
  return [min, max] as const
}

export function numberLabel(value: number, precision = 5) {
  const n = Number(value.toPrecision(precision))
  if (n === 0) return '0'
  return (Math.abs(n) < 1e-3 || Math.abs(n) >= 1e5 ? n.toExponential() : String(n))
    .replace('e+', 'e')
    .replaceAll('-', '−')
}

function axisTicks(a: number, b: number, count: number) {
  try {
    return ticks(a, b, count)
  } catch (error) {
    // d3's reciprocal tick increment can overflow on subnormal spans.
    if (error instanceof RangeError) throw Error(rangeError)
    throw error
  }
}

export function axis(values: number[], log = false, count = 5, integer = false) {
  let [a, b] = limits(values)
  if (log && a <= 0) throw Error('对数坐标的数值须大于零。')
  if (a === b) {
    const margin = Math.abs(a) * 0.1 || 1
    a -= margin
    b += margin
  }
  const transform = (x: number) => (log ? Math.log10(x) : x)
  const lo = transform(a),
    hi = transform(b)
  if (!Number.isFinite(hi - lo) || hi <= lo) throw Error(rangeError)
  let start = lo,
    end = hi
  let labels: number[]
  if (log && hi - lo >= 1) {
    const interval = Math.max(1, Math.ceil((hi - lo) / count))
    const first = Math.floor(lo)
    start = first
    end = first + Math.ceil((hi - first) / interval) * interval
    labels = Array.from({ length: 1 + (end - start) / interval }, (_, i) => 10 ** (first + i * interval))
  } else if (log) {
    // Close values need local tick labels even if they are within the same decade.
    labels = axisTicks(a, b, count)
  } else {
    ;[start, end] = nice(lo, hi, count)
    labels = axisTicks(start, end, count).filter((v) => !integer || Number.isInteger(v))
  }
  if (
    !(end > start) ||
    !Number.isFinite(end - start) ||
    labels.length < 2 ||
    labels.some((v) => !Number.isFinite(v) || (log && v <= 0))
  )
    throw Error(rangeError)
  const position = (n: number) => (transform(n) - start) / (end - start)
  let precision = 5
  while (new Set(labels.map((v) => numberLabel(v, precision))).size < labels.length) {
    if (++precision > 15) throw Error(rangeError)
  }
  return { position, ticks: labels.map((v) => ({ at: position(v), text: numberLabel(v, precision) })) }
}

function observed(series: PlotSeries) {
  return series.values.filter((v) => v !== null)
}

// Decimal input may land just outside a calculated boundary (0.3 < 0.1 + 0.2).
// Only correct roundoff at the scale of the operands. Never merge narrow bins.
function boundary(value: number, a: number, b: number, spacing: number) {
  const tolerance = 2 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))
  if (tolerance >= spacing / 2) return value
  const rounded = Math.abs(value) <= tolerance ? 0 : Number(value.toPrecision(14))
  return Math.abs(value - rounded) <= tolerance ? rounded : value
}

// R-7 quantiles and Tukey whiskers, including actual observations on the fences.
export function boxStats(series: PlotSeries) {
  const values = observed(series).sort((a, b) => a - b)
  const q1 = quantileSorted(values, 0.25)!
  const median = quantileSorted(values, 0.5)!
  const q3 = quantileSorted(values, 0.75)!
  const fence = 1.5 * (q3 - q1)
  const lower = boundary(q1 - fence, q1, q3, fence)
  const upper = boundary(q3 + fence, q1, q3, fence)
  const low = values.find((v) => v >= lower)!
  const high = values.findLast((v) => v <= upper)!
  return { q1, median, q3, low, high, outliers: values.filter((v) => v < low || v > high) }
}

export function histogram(values: number[], count: number) {
  const [a, b] = limits(values)
  if (a === b) {
    const pad = Math.abs(a) * 0.05 || 0.5
    return [{ left: a - pad, right: a + pad, count: values.length }]
  }
  const n = count || Math.ceil(Math.log2(values.length)) + 1
  const edges = Array.from({ length: n - 1 }, (_, i) =>
    boundary(a + (b - a) * ((i + 1) / n), a, b, (b - a) / n),
  )
  const bins = bin().domain([a, b]).thresholds(edges)(values)
  if (bins.length !== n || bins.some((d) => d.x0! >= d.x1!)) throw Error(rangeError)
  return bins.map((d) => ({ left: d.x0!, right: d.x1!, count: d.length }))
}

export function linearFit(xs: number[], series: PlotSeries) {
  const x = xs.filter((_, i) => series.values[i] !== null),
    y = observed(series)
  const [left, right] = limits(x)
  if (left === right) throw Error('线性拟合至少需要两个不同的横轴值。')
  // Regress in unit coordinates. This keeps constant responses exactly
  // constant and prevents squared deviations from overflowing or vanishing.
  const [bottom, top] = limits(y)
  const dx = right - left,
    dy = top - bottom
  const u = x.map((v) => (v - left) / dx),
    v = y.map((z) => (z - bottom) / (dy || 1))
  const mx = mean(u)!,
    my = mean(v)!
  const xx = sum(u, (z) => (z - mx) ** 2)
  const yy = sum(v, (z) => (z - my) ** 2)
  const xy = sum(u, (z, i) => (z - mx) * (v[i] - my))
  const gradient = xy / xx
  const slope = (gradient * dy) / dx
  const r2 = yy ? Math.min(1, (xy / Math.sqrt(xx) / Math.sqrt(yy)) ** 2) : undefined
  const points = [left, right].map((x, i) => ({ x, y: bottom + dy * (my + gradient * (i - mx)) }))
  const intercept = points[0].y - slope * left
  if (
    (gradient !== 0 && slope === 0) ||
    ![slope, intercept, r2 ?? 0, ...points.map((p) => p.y)].every(Number.isFinite)
  )
    throw Error(rangeError)
  return { slope, intercept, r2, points, n: x.length }
}

export function analyse(plot: ScientificPlot, table: PlotTable) {
  const data = plotData(table, plot)
  const { series, numericX } = data
  const { kind } = plot
  const bars = kind === 'bar'
  const bins = kind === 'histogram' ? histogram(observed(series[0]), plot.bins) : undefined
  const boxes = kind === 'box' ? series.map(boxStats) : undefined
  const fit =
    plot.fit && kind === 'scatter' && series.length === 1 && !plot.logX && !plot.logY
      ? linearFit(data.x as number[], series[0])
      : undefined
  const categories = boxes ? plot.ys : data.x.map(String)
  const x = bins
    ? axis([bins[0].left, bins.at(-1)!.right])
    : numericX
      ? axis(data.x as number[], plot.logX)
      : undefined
  const values = bins
    ? bins.map((b) => b.count)
    : series.flatMap((s) =>
        s.values.flatMap((v, i) => {
          if (v === null) return []
          const error = s.errors?.[i] ?? 0
          return error ? [v - error, v + error] : [v]
        }),
      )
  if (bars || bins) values.push(0)
  if (bars && !values.some((v) => v !== 0)) values.push(1)
  if (fit) values.push(...fit.points.map((point) => point.y))
  const y = axis(values, plot.logY, 5, !!bins)
  return { ...data, xAxis: x, yAxis: y, categories, boxes, bins, fit }
}
export type Analysis = ReturnType<typeof analyse>
