import {
  clamp,
  emptyDiagram,
  minCanvasSide,
  newNode,
  nodeLimit,
  outlineLimit,
  outlineScale,
  type Point,
} from './diagram'
import { maxLabel } from './options'
import { hexColor, tooComplex, traceFrames, type Raster } from './traceFrames'
import { colorLayers } from './traceColors'

export const traceAccept = '.png,.jpg,.jpeg,.webp'

type Region = { left: number; right: number; top: number; bottom: number; loops: Point[][] }

// Marching squares on pixel centres. Adjacent cells share integer edge IDs,
// so subpixel interpolation cannot leave unclosed seams in a letter or arrow.
function regions(shade: Float32Array, width: number, height: number, pixels?: number[]) {
  const stride = width + 2
  const at = (i: number) => {
    const x = (i % stride) - 1,
      y = Math.floor(i / stride) - 1
    return x < 0 || x >= width || y < 0 || y >= height ? 0 : shade[y * width + x]
  }
  const links = new Map<number, number[]>()
  function link(a: number, b: number) {
    if (!links.has(a)) links.set(a, [])
    if (!links.has(b)) links.set(b, [])
    links.get(a)!.push(b)
    links.get(b)!.push(a)
    if (links.size > 120000) throw Error(tooComplex)
  }
  const level = 0.31
  function cell(i: number) {
    const a = at(i),
      d = at(i + stride),
      b = at(i + 1),
      c = at(i + stride + 1)
    const code = +(a >= level) + 2 * +(b >= level) + 4 * +(c >= level) + 8 * +(d >= level)
    const top = 2 * i,
      left = top + 1,
      right = top + 3,
      bottom = top + 2 * stride
    switch (code) {
      case 1:
      case 14:
        link(top, left)
        break
      case 2:
      case 13:
        link(top, right)
        break
      case 3:
      case 12:
        link(left, right)
        break
      case 4:
      case 11:
        link(right, bottom)
        break
      case 6:
      case 9:
        link(top, bottom)
        break
      case 7:
      case 8:
        link(left, bottom)
        break
      case 5:
      case 10:
        // Keep thin diagonal strokes connected.
        if (code === 5) {
          link(top, right)
          link(bottom, left)
        } else {
          link(top, left)
          link(bottom, right)
        }
    }
  }
  if (pixels) {
    // Only visit cells adjacent to this paint. The first painted corner
    // in row order owns the cell, so no per-colour bitmap scan is needed.
    for (const k of pixels) {
      if (shade[k] < level) continue
      const i = (Math.floor(k / width) + 1) * stride + (k % width) + 1
      cell(i)
      if (at(i - 1) < level) cell(i - 1)
      if (at(i - stride) < level && at(i - stride + 1) < level) cell(i - stride)
      if (at(i - stride - 1) < level && at(i - stride) < level && at(i - 1) < level) cell(i - stride - 1)
    }
  } else {
    for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) cell(y * stride + x)
  }
  function cross(edge: number): Point {
    const i = edge >> 1,
      vertical = edge & 1
    const a = at(i),
      b = at(i + (vertical ? stride : 1))
    // A fine stroke can occupy fractions of two pixels, neither darker
    // than 50%. Use the covered area on both sides to locate the edge.
    const strideAt = vertical ? stride : 1
    const reverse = a > b
    const outer = Math.min(a, b),
      inner = Math.max(a, b)
    const beyond = at(reverse ? i - strideAt : i + 2 * strideAt)
    const coverage = beyond < level ? 1 - inner / 2 - outer : 1.5 - inner - outer
    const offset = clamp(coverage * 0.9 + (0.1 * (level - outer)) / (inner - outer), 0.96, 0.04)
    const t = reverse ? 1 - offset : offset
    return [
      clamp((i % stride) - 0.5 + (vertical ? 0 : t), width),
      clamp(Math.floor(i / stride) - 0.5 + (vertical ? t : 0), height),
    ]
  }
  const result: Region[] = []
  for (const start of links.keys()) {
    let left = width,
      top = height,
      right = 0,
      bottom = 0
    let current = start,
      previous = -1
    const loop: Point[] = []
    do {
      const point = cross(current)
      const [x, y] = point
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
      // Drop collinear samples along straight segments.
      const a = loop.at(-2),
        b = loop.at(-1)
      if (a && b && Math.abs((x - b[0]) * (b[1] - a[1]) - (y - b[1]) * (b[0] - a[0])) < 0.001) loop.pop()
      loop.push(point)
      const [first, second] = links.get(current)!
      links.delete(current)
      const next = first === previous ? second : first
      previous = current
      current = next
    } while (current !== start)
    if (loop.length >= 3 && (right - left) * (bottom - top) > 0.25)
      result.push({ left, right, top, bottom, loops: [loop] })
    if (result.length > 6500) throw Error(tooComplex)
  }
  return result
}

function merge(a: Region, b: Region) {
  a.left = Math.min(a.left, b.left)
  a.top = Math.min(a.top, b.top)
  a.right = Math.max(a.right, b.right)
  a.bottom = Math.max(a.bottom, b.bottom)
  a.loops.push(...b.loops)
}

function inside([x, y]: Point, loop: Point[]) {
  let contained = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [u, v] = loop[i],
      [a, b] = loop[j]
    if (v > y !== b > y && x < ((a - u) * (y - v)) / (b - v) + u) contained = !contained
  }
  return contained
}

// Keep counters inside glyphs and join neighbouring letters on the same
// baseline. A whole line can then be moved or recoloured in one operation.
function groupOutlines(items: Region[]) {
  const area = (a: Region) => (a.right - a.left) * (a.bottom - a.top)
  const groups: Region[] = []
  for (const item of items.sort((a, b) => area(b) - area(a))) {
    const parent = groups.find(
      (g) =>
        g.left <= item.left &&
        g.right >= item.right &&
        g.top <= item.top &&
        g.bottom >= item.bottom &&
        inside(item.loops[0][0], g.loops[0]),
    )
    if (parent) merge(parent, item)
    else groups.push(item)
  }
  const lines: Region[] = []
  for (const item of groups.sort((a, b) => a.left - b.left)) {
    const h = item.bottom - item.top
    const line = lines.find((l) => {
      const height = l.bottom - l.top
      const scale = Math.max(height, h)
      if (scale > 48 || item.right - item.left > 2 * scale) return false
      const overlap = Math.min(l.bottom, item.bottom) - Math.max(l.top, item.top)
      return (
        item.left - l.right < scale * 0.65 && overlap > scale * 0.32 && Math.min(h, height) >= scale * 0.32
      )
    })
    if (line) merge(line, item)
    else lines.push(item)
  }
  // Dots above letters and punctuation can sit outside the main baseline.
  const result: Region[] = []
  for (const item of lines.sort((a, b) => area(b) - area(a))) {
    const line =
      area(item) < 10 &&
      result.find(
        (l) =>
          l.bottom - l.top <= 48 &&
          item.left >= l.left - 1 &&
          item.right <= l.right + 1 &&
          Math.max(l.top - item.bottom, item.top - l.bottom) <= 3,
      )
    if (line) merge(line, item)
    else result.push(item)
  }
  return result
}

function outline(image: Raster, { left, top, right, bottom, loops }: Region, color?: string) {
  const w = Math.max(1, right - left),
    h = Math.max(1, bottom - top)
  const x = Math.min(left, image.width - w),
    y = Math.min(top, image.height - h)
  let remaining = outlineLimit
  let ink = 0,
    darkest = 255
  const contours = loops.map((loop) => {
    remaining -= loop.length
    if (remaining < 0) throw Error(tooComplex)
    return loop.map(([u, v]): Point => {
      const i =
        (Math.min(image.height - 1, Math.floor(v)) * image.width + Math.min(image.width - 1, Math.floor(u))) *
        4
      const r = image.data[i],
        g = image.data[i + 1],
        b = image.data[i + 2]
      if (Math.max(r, g, b) < darkest) {
        darkest = Math.max(r, g, b)
        ink = (r << 16) | (g << 8) | b
      }
      return [Math.round(((u - x) / w) * outlineScale), Math.round(((v - y) / h) * outlineScale)]
    })
  })
  // Very thin lines may have no fully covered pixel in the source.
  if (darkest < 102) ink = 0
  return {
    ...newNode('stack', x, y),
    w,
    h,
    color: 'ink' as const,
    graphic: { kind: 'outline' as const, stroke: color ?? hexColor(ink), fill: 'none', contours },
  }
}

// A faint caption on white paper can be lighter than the antialiasing of
// a black arrow. Normalize its contrast only when no dark stroke is nearby.
function lightInk(shade: Float32Array, width: number, height: number) {
  const adjusted = shade.slice()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = y * width + x
      if (shade[k] < 0.08 || shade[k] > 0.36) continue
      let peak = 0,
        min = 1
      for (let j = Math.max(y - 3, 0); j <= Math.min(y + 3, height - 1) && peak <= 0.36; j++) {
        for (let i = Math.max(x - 3, 0); i <= Math.min(x + 3, width - 1); i++) {
          const value = shade[j * width + i]
          peak = Math.max(peak, value)
          min = Math.min(min, value)
        }
      }
      if (min < 0.035 && peak >= 0.18 && peak <= 0.36) adjusted[k] /= 0.38
    }
  }
  return adjusted
}

export function traceDiagram(image: Raster, title: string) {
  const { width, height, data } = image
  if (Math.min(width, height) < minCanvasSide) throw Error('图片太小，请选择更清晰的原图。')
  const shade = new Float32Array(width * height)
  let dark = 0,
    colored = 0
  for (let i = 0; i < shade.length; i++) {
    const j = 4 * i
    // Grayscale coverage for subpixel-antialiased text. The frame pass
    // uses the actual paper colour as the baseline inside each panel.
    const r = data[j],
      g = data[j + 1],
      b = data[j + 2]
    shade[i] = 1 - (r + 2 * g + b) / 1020
    if (shade[i] > 0.5) dark++
    const low = Math.min(r, g, b)
    if (low < 170 && Math.max(r, g, b) - low > 45) colored++
  }
  if (dark > shade.length * 0.4) throw Error('请使用浅色背景、深色线条的示意图。')
  const diagram = emptyDiagram(title.trim().slice(0, maxLabel) || '原图重绘')
  diagram.canvasWidth = width
  diagram.height = height
  if (colored > shade.length * 0.008) {
    diagram.nodes = colorOutlines(image)
    if (!diagram.nodes.length) throw Error('没有识别到图形。')
    return diagram
  }
  diagram.nodes = traceFrames(image, shade)
  const parts = groupOutlines(regions(lightInk(shade, width, height), width, height))
  if (diagram.nodes.length + parts.length > nodeLimit) throw Error(tooComplex)
  for (const part of parts) diagram.nodes.push(outline(image, part))
  if (!diagram.nodes.length) throw Error('没有识别到线条，请选择清晰的示意图。')
  return diagram
}

export async function traceFile(file: File, title?: string, signal?: AbortSignal) {
  const { canvasFor } = await import('../reader/ocr')
  const canvas = await canvasFor(file)
  try {
    signal?.throwIfAborted()
    const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return traceDiagram(image, title ?? file.name.replace(/\.[^.]+$/, ''))
  } finally {
    canvas.width = canvas.height = 0
  }
}

// Douglas-Peucker simplification is bounded to a fraction of a pixel, well
// below the pen width. Keep small punctuation, arrowheads and counters.
function simplify(points: Point[]) {
  if (points.length < 8) return points
  const keep = new Uint8Array(points.length)
  const stack = [0, points.length - 1]
  keep[0] = keep[points.length - 1] = 1
  while (stack.length) {
    const end = stack.pop()!,
      start = stack.pop()!
    const [x, y] = points[start],
      [u, v] = points[end]
    const dx = u - x,
      dy = v - y
    const length = dx * dx + dy * dy || 1
    let best = 0.18 ** 2,
      at = -1
    for (let i = start + 1; i < end; i++) {
      const a = points[i][0] - x,
        b = points[i][1] - y
      const t = clamp((a * dx + b * dy) / length, 1)
      const d = (a - dx * t) ** 2 + (b - dy * t) ** 2
      if (d > best) {
        best = d
        at = i
      }
    }
    if (at !== -1) {
      keep[at] = 1
      stack.push(start, at, at, end)
    }
  }
  const reduced = points.filter((_, i) => keep[i])
  return reduced.length >= 3 ? reduced : points
}

function colorOutlines(image: Raster) {
  const { width, height } = image
  const shade = new Float32Array(width * height)
  const layers = []
  let count = 0,
    vertices = 0
  for (const { rgb, pixels, alpha } of colorLayers(image)) {
    if (!pixels.length) continue
    for (const i of pixels) shade[i] = alpha ? alpha[i] : 1
    const items = regions(shade, width, height, pixels).filter(
      (r) => (r.right - r.left) * (r.bottom - r.top) >= (alpha ? 0.82 : 4),
    )
    for (const i of pixels) shade[i] = 0
    for (const item of items) {
      item.loops[0] = simplify(item.loops[0])
      vertices += item.loops[0].length
    }
    if (vertices > 380000) throw Error(tooComplex)
    const groups = groupOutlines(items)
    if (groups.length) {
      const color = hexColor((rgb[0] << 16) | (rgb[1] << 8) | rgb[2])
      count += groups.length
      layers.push({ color, groups })
    }
  }
  return layers.flatMap(({ groups, color }) => {
    // Keep large objects separate. If the sheet would overflow, combine
    // nearby marks of the same colour rather than dropping any of them.
    const limit =
      count <= nodeLimit
        ? groups.length
        : 1 + Math.floor(((nodeLimit - layers.length) * groups.length) / count)
    const kept = groups.slice(0, limit)
    for (const g of groups.slice(limit)) {
      let best = Infinity,
        target = kept[0]
      for (const item of kept) {
        const dx = item.left + item.right - g.left - g.right
        const dy = item.top + item.bottom - g.top - g.bottom
        const d = dx * dx + dy * dy
        if (d < best) {
          target = item
          best = d
        }
      }
      merge(target, g)
    }
    return kept.map((g) => outline(image, g, color))
  })
}
