import { parsePlotTable, plotSeriesLimit } from '../plots/data'
import { kinds, maxLabel, maxPlots, palettes, projectBytes } from '../plots/options'
import { edgeLimit, nodeLimit, ports, shapes, tones } from '../plots/diagram'
import { figureBytes } from '../plots/model'
import { validRaster } from '../plots/raster'
import { bool, number, object, shape, type Guard } from './guards'

export const plotId: Guard = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v)
const label: Guard = (v) => typeof v === 'string' && v.length <= maxLabel
const validTable: Guard = (text) => {
  if (typeof text !== 'string') return false
  try {
    return parsePlotTable(text).numeric.length > 0
  } catch {
    return false
  }
}

// A partial column selection is an editable state. Validate the source independently
// so a user can resume configuring a plot even before it can be rendered.
const validPlot = shape(
  {
    id: plotId,
    name: label,
    updated: number,
    source: label,
    text: validTable,
    kind: (x) => typeof x === 'string' && Object.hasOwn(kinds, x),
    x: label,
    ys: (v) =>
      Array.isArray(v) && v.length <= plotSeriesLimit && v.every(label) && new Set(v).size === v.length,
    xLabel: label,
    yLabel: label,
    title: label,
    palette: (x) => typeof x === 'string' && Object.hasOwn(palettes, x),
    width: (x) => x === 85 || x === 180,
    ratio: (x) => x === '4:3' || x === '3:2' || x === '16:9',
    font: (x) => x === 'sans' || x === 'serif',
    grid: bool,
    legend: bool,
    markers: bool,
    fit: bool,
    bins: (x) => typeof x === 'number' && Number.isInteger(x) && (x === 0 || (x >= 2 && x <= 100)),
  },
  { logX: bool, logY: bool, error: label },
)

const within =
  (min: number, max: number): Guard =>
  (v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const member =
  (options: object): Guard =>
  (v) =>
    typeof v === 'string' && Object.hasOwn(options, v)
const points: Guard = (v) =>
  Array.isArray(v) &&
  v.length >= 2 &&
  v.length <= 2048 &&
  v.every((p) => Array.isArray(p) && p.length === 2 && p.every(within(0, 1)))
const item = {
  id: plotId,
  label: (v: unknown) => typeof v === 'string' && v.length <= 500,
  color: member(tones),
  dashed: bool,
}
const node = shape({
  ...item,
  shape: member(shapes),
  x: within(0, 1000),
  y: within(0, 800),
  w: within(20, 1000),
  h: within(20, 800),
  size: within(10, 64),
  bold: bool,
})
const edge = shape({
  ...item,
  from: plotId,
  to: plotId,
  start: member(ports),
  end: member(ports),
  route: (v) => v === 'straight' || v === 'elbow' || v === 'curve',
  arrow: (v) => v === 'end' || v === 'none' || v === 'both',
})
const diagram = shape({
  id: plotId,
  name: label,
  updated: number,
  width: (x) => x === 85 || x === 180,
  font: (x) => x === 'sans' || x === 'serif',
  height: within(300, 800),
  sketch: (v) => v === undefined || bool(v),
  nodes: (v) => Array.isArray(v) && v.length <= nodeLimit && v.every(node),
  edges: (v) => Array.isArray(v) && v.length <= edgeLimit && v.every(edge),
})
const validFigure: Guard = (v) => {
  if (!object(v) || v.kind !== 'diagram') return validPlot(v)
  if (!diagram(v) || !Array.isArray(v.nodes) || !Array.isArray(v.edges)) return false
  const ids = new Set(v.nodes.map((n) => n.id))
  return (
    new Set([...ids, ...v.edges.map((e) => e.id)]).size === v.nodes.length + v.edges.length &&
    v.nodes.every(
      (n) =>
        n.x + n.w <= 1000 &&
        n.y + n.h <= Number(v.height) &&
        (n.shape === 'image' ? validRaster(n.src) : n.src === undefined) &&
        (n.shape === 'pen' ? points(n.points) : n.points === undefined),
    ) &&
    v.edges.every((e) => e.from !== e.to && ids.has(e.from) && ids.has(e.to))
  )
}

export const plotFields = {
  plotId,
  plots: (v: unknown) =>
    Array.isArray(v) &&
    v.length <= maxPlots &&
    v.every(validFigure) &&
    new Set(v.map((p) => p.id)).size === v.length &&
    figureBytes(v) <= projectBytes,
}
export const validPlotData = shape({}, plotFields)
