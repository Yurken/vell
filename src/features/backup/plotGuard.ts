import { parsePlotTable, plotSeriesLimit } from '../plots/data'
import { kinds, maxLabel, maxPlots, palettes, projectBytes } from '../plots/options'
import {
  edgeLimit,
  maxCanvasSide,
  nodeLimit,
  outlineLimit,
  outlineScale,
  penPointLimit,
  ports,
  shapes,
  symbols,
  tones,
  sheetWidth,
  validCanvasSide,
  validConnection,
  type DiagramEdge,
} from '../plots/diagram'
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
  v.length <= penPointLimit &&
  v.every((p) => Array.isArray(p) && p.length === 2 && p.every(within(0, 1)))
const item = {
  id: plotId,
  label: (v: unknown) => typeof v === 'string' && v.length <= 500,
  color: member(tones),
  dashed: bool,
}
const ink: Guard = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const paint: Guard = (v) => v === 'none' || ink(v)
const graphic = shape(
  {
    kind: (v) => typeof v === 'string' && ['panel', 'module', 'oval', 'type', 'outline', 'linePlot', 'barsPlot', ...symbols].includes(v),
    fill: paint,
    stroke: paint,
  },
  {
    ink,
    radius: within(0, maxCanvasSide),
    weight: within(0.1, 20),
    style: (v) => typeof v === 'string' && ['r', 'i', 'b', 'v'].includes(v),
  },
)
function validContours(value: unknown) {
  let remaining = outlineLimit
  return Array.isArray(value) && value.length > 0 && value.every((loop) =>
    Array.isArray(loop) && loop.length >= 3 && (remaining -= loop.length) >= 0 &&
    loop.every((point) => Array.isArray(point) && point.length === 2 &&
      point.every((v) => Number.isInteger(v) && v >= 0 && v <= outlineScale)),
  )
}
const node = shape(
  {
    ...item,
    shape: member(shapes),
    x: within(0, maxCanvasSide),
    y: within(0, maxCanvasSide),
    w: within(1, maxCanvasSide),
    h: within(1, maxCanvasSide),
    size: within(1, 64),
    bold: bool,
  },
  { groupId: plotId, graphic, parentId: plotId, section: (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(v) },
)
const endpoint: Guard = (v) => v === '' || plotId(v)
const edge = shape(
  {
    ...item,
    from: endpoint,
    to: endpoint,
    start: member(ports),
    end: member(ports),
    route: (v) => v === 'straight' || v === 'elbow' || v === 'curve',
    arrow: (v) => v === 'end' || v === 'none' || v === 'both',
  },
  { ink, weight: within(0.1, 20), waypoints: (v) => Array.isArray(v) && v.length <= 8 },
)
const diagram = shape({
  id: plotId,
  name: label,
  updated: number,
  width: (x) => x === 85 || x === 180,
  font: (x) => x === 'sans' || x === 'serif',
  canvasWidth: (v) => v === undefined || validCanvasSide(v),
  height: validCanvasSide,
  sketch: (v) => v === undefined || bool(v),
  nodes: (v) => Array.isArray(v) && v.length <= nodeLimit && v.every(node),
  edges: (v) => Array.isArray(v) && v.length <= edgeLimit && v.every(edge),
})
const validFigure: Guard = (v) => {
  if (!object(v) || v.kind !== 'diagram') return validPlot(v)
  if (!diagram(v) || !Array.isArray(v.nodes) || !Array.isArray(v.edges)) return false
  const width = Number(v.canvasWidth ?? sheetWidth)
  const ids = new Set(v.nodes.map((n) => n.id))
  const parents = new Map<string, string | undefined>()
  for (const n of v.nodes) {
    if (n.section && n.shape !== 'group') return false
    if (n.section) parents.set(n.id, n.parentId)
  }
  for (const n of v.nodes) {
    let hops = 0
    for (let p = n.parentId; p; p = parents.get(p)) {
      if (!parents.has(p) || ++hops > parents.size) return false
    }
  }
  const validEnd = (id: string, point: unknown) =>
    id
      ? ids.has(id) && point === undefined
      : Array.isArray(point) &&
        point.length === 2 &&
        within(0, width)(point[0]) &&
        within(0, Number(v.height))(point[1])
  return (
    new Set([...ids, ...v.edges.map((e) => e.id)]).size === v.nodes.length + v.edges.length &&
    v.nodes.every(
      (n) =>
        (n.graphic
          ? n.shape ===
              ({ panel: 'group', module: 'box', oval: 'ellipse', type: 'text' } as Record<string, string>)[n.graphic.kind] ||
            (n.shape === 'stack' && (symbols.includes(n.graphic.kind) || ['outline','linePlot','barsPlot'].includes(n.graphic.kind)))
          : n.w >= 20 && n.h >= 20 && n.size >= 10) &&
        (n.graphic?.kind === 'linePlot' || n.graphic?.kind === 'barsPlot'
          ? Array.isArray(n.graphic.samples) && n.graphic.samples.length >= 2 &&
            n.graphic.samples.length <= 64 && n.graphic.samples.every(within(0, 100))
          : n.graphic?.samples === undefined) &&
        (n.graphic?.kind === 'outline' ? validContours(n.graphic.contours) : n.graphic?.contours === undefined) &&
        n.x + n.w <= width + 0.000001 &&
        n.y + n.h <= Number(v.height) + 0.000001 &&
        (n.shape === 'image' ? validRaster(n.src) : n.src === undefined) &&
        (n.shape === 'pen' ? points(n.points) : n.points === undefined),
    ) &&
    v.edges.every(
      (e: DiagramEdge) =>
        validEnd(e.from, e.startPoint) &&
        validEnd(e.to, e.endPoint) &&
        (!e.waypoints || e.waypoints.every((p) => validEnd('', p))) &&
        validConnection(e),
    )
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
