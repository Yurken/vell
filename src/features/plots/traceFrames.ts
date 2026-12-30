import { newNode, nodeLimit, type DiagramNode } from './diagram'

export type Raster = Pick<ImageData, 'width' | 'height' | 'data'>
export const tooComplex = '线条过多，请裁剪到单张浅底示意图后重试。'

type Rule = { start: number; end: number; center: number; weight: number }
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]

// Coalesce adjacent dark scan lines, then sample across the stroke away
// from corners and junctions. The coverage also gives subpixel line widths.
function rules(shade: Float32Array, width: number, height: number, vertical: boolean) {
  const length = vertical ? height : width
  const count = vertical ? width : height
  const at = (i: number, j: number) => shade[vertical ? i + j * width : j + i * width]
  const all: Rule[] = []
  let previous: Rule[] = []
  for (let i = 0; i < count; i++) {
    const row: Rule[] = []
    let start = 0
    for (let j = 0; j <= length; j++) {
      if (j < length && at(i, j) > 0.5) continue
      if (j - start >= 12) {
        const match = previous.find((r) => Math.abs(r.start - start) <= 8 && Math.abs(r.end - j) <= 8)
        if (match) {
          match.start = Math.min(start, match.start)
          match.end = Math.max(j, match.end)
          match.weight++
          row.push(match)
        } else {
          const r = { start, end: j, center: i, weight: 1 }
          all.push(r)
          row.push(r)
          if (all.length > 2048) throw Error(tooComplex)
        }
      }
      start = j + 1
    }
    previous = row
  }
  return all
    .filter((r) => r.weight <= 16)
    .map((r) => {
      const centers = [],
        weights = []
      for (let k = 1; k <= 7; k++) {
        const j = Math.floor(r.start + ((r.end - r.start) * k) / 8)
        let mass = 0,
          moment = 0
        for (let i = Math.max(0, r.center - 1); i < Math.min(count, r.center + r.weight + 1); i++) {
          const value = at(i, j)
          mass += value
          moment += value * (i + 0.5)
        }
        if (mass > 0.5) {
          centers.push(moment / mass)
          weights.push(mass)
        }
      }
      return { ...r, center: median(centers), weight: median(weights) }
    })
    .filter((r) => r.weight >= 0.6)
}

function colorAt({ data, width }: Raster, x: number, y: number) {
  const i = (Math.floor(y) * width + Math.floor(x)) * 4
  return (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
}
export const hexColor = (value: number) => '#' + value.toString(16).padStart(6, '0')

function frameColor(image: Raster, x: number, y: number, w: number, h: number, inset: number) {
  // Sample inside the perimeter so a parent retains its own background.
  const colors = new Map<number, number>()
  let mode = 0xffffff,
    count = 0
  function add(color: number) {
    const n = (colors.get(color) ?? 0) + 1
    colors.set(color, n)
    if (n > count) {
      mode = color
      count = n
    }
  }
  for (let i = 1; i < 32; i++) {
    const u = x + (w * i) / 32,
      v = y + (h * i) / 32
    add(colorAt(image, u, y + inset))
    add(colorAt(image, u, y + h - inset))
    add(colorAt(image, x + inset, v))
    add(colorAt(image, x + w - inset, v))
  }
  return hexColor(mode)
}

// Only promote a frame when four independent strokes agree. A vertical
// wire through a stack of aligned boxes must not join them into one panel.
export function traceFrames(image: Raster, shade: Float32Array) {
  const { width, height } = image
  const horizontal = rules(shade, width, height, false)
  const vertical = rules(shade, width, height, true)
  const frames: DiagramNode[] = []
  const used = new Set<Rule>()
  for (const top of horizontal) {
    if (used.has(top)) continue
    const span = top.end - top.start
    const tolerance = Math.min(32, 3 + span * 0.15)
    const sides = vertical.filter(
      (side) =>
        Math.abs(side.start - top.center) < tolerance &&
        side.center >= top.start - tolerance &&
        side.center <= top.end + tolerance &&
        !used.has(side),
    )
    if (sides.length < 2) continue
    for (const bottom of horizontal) {
      const h = bottom.center - top.center
      if (
        h < 10 ||
        used.has(bottom) ||
        Math.abs(bottom.start - top.start) > 5 ||
        Math.abs(bottom.end - top.end) > 5
      )
        continue
      const candidates = sides.filter(
        (s) =>
          Math.abs(s.end - bottom.center) < tolerance &&
          Math.abs(s.start - top.center - (bottom.center - s.end)) < 5,
      )
      const left = candidates.find((s) => s.center < top.start + 3)
      const right = candidates.find((s) => s.center > top.end - 3)
      if (!left || !right) continue
      const x = left.center,
        y = top.center,
        w = right.center - x
      const weight = (left.weight + right.weight + top.weight + bottom.weight) / 4
      if (w < 10 || weight > Math.min(w, h) / 3) continue
      const gap = median([top.start - x, x + w - top.end, left.start - y, y + h - left.end])
      const radius = Math.min(
        w / 2,
        h / 2,
        Math.max(0, gap + Math.sqrt(2 * weight * Math.max(0, gap + weight / 2)) + weight / 2),
      )
      // Rings and operators can have four short straight tangents. Leave
      // them as contours instead of turning them into opaque panels.
      if (radius > Math.min(w, h) * 0.4) continue
      const fill = frameColor(image, x, y, w, h, weight / 2 + 1.5)
      frames.push({
        ...newNode('group', x, y),
        w,
        h,
        color: 'ink',
        dashed: false,
        bold: false,
        label: '',
        graphic: { kind: 'panel', stroke: '#000000', fill, radius, weight: weight * 0.96 },
      })
      if (frames.length >= nodeLimit) throw Error(tooComplex)
      for (const side of [top, bottom, left, right]) used.add(side)
      break
    }
  }
  // Remove just the frame stroke, not the contents. A signed distance
  // from the rounded boundary keeps arrows terminating at the border.
  for (const { x, y, w, h, graphic } of frames) {
    const radius = graphic!.radius!
    const margin = graphic!.weight! / 2 + 0.55
    const paper = parseInt(graphic!.fill.slice(1), 16)
    const base = Math.max(paper >> 16, (paper >> 8) & 255, paper & 255) / 255
    for (let j = Math.max(0, Math.floor(y - margin)); j < Math.min(height, y + h + margin); j++) {
      const dy = Math.abs(j + 0.5 - y - h / 2) - h / 2 + radius
      for (let i = Math.max(0, Math.floor(x - margin)); i < Math.min(width, x + w + margin); i++) {
        const dx = Math.abs(i + 0.5 - x - w / 2) - w / 2 + radius
        const distance = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy)
        const k = j * width + i
        if (Math.abs(distance - radius) < margin) {
          // At junctions only mask the solid centre of the border.
          if (shade[k] < 0.95 || Math.abs(distance - radius) < margin - 0.9) shade[k] = 0
        } else if (distance < radius && base > 0.6) {
          const offset = 4 * k
          const r = image.data[offset],
            g = image.data[offset + 1],
            b = image.data[offset + 2]
          shade[k] = Math.max(0, 1 - Math.max(r, g, b) / (base * 255))
        }
      }
    }
  }
  return frames.sort((a, b) => b.w * b.h - a.w * a.h)
}
