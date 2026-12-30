import type { LineTranslation } from '../../shared/model'
import { selectedLines, type PdfLine } from './pdfLines'
import { clamp, sourceAt, type Rect } from './shared'
import { marksForRange } from './selection'
import type { RenderedPage } from './usePdfPage'

export type Slot = Rect & { fontSize: number }
export type Substitution = Slot & { value: string; more: boolean }

// A justified run in the text layer can be off by part of a letter. Refine
// just its two ends against the nearby word spaces. This is optional and
// never requires a blank scanline or a copy of the page.
function wordEdge(canvas: HTMLCanvasElement | null, line: PdfLine, width: number, x: number) {
  if (!canvas) return x
  const density = canvas.width / width
  const em = line.em * density
  const left = Math.max(0, Math.floor(x * density - em * 0.85))
  const right = Math.min(canvas.width, Math.ceil(x * density + em * 0.85))
  const top = Math.max(0, Math.floor((line.baseline - line.em * 0.72) * density))
  const height = Math.max(1, Math.round(em * 0.87))
  try {
    const bitmap = canvas.getContext('2d')?.getImageData(left, top, right - left, height)
    if (!bitmap) return x
    let best = -Infinity,
      result = x,
      start = 0
    for (let col = 0; col < bitmap.width; col++) {
      let dark = false
      for (let y = 0; y < height; y++) {
        const index = (y * bitmap.width + col) * 4
        if (bitmap.data[index] < 190 || bitmap.data[index + 1] < 190 || bitmap.data[index + 2] < 190) {
          dark = true
          break
        }
      }
      if (!dark) continue
      if (col > start && start > 0) {
        const middle = left + (start + col) / 2
        const score = 2 * Math.min(col - start, em * 0.45) - Math.abs(x * density - middle)
        if (score > best && Math.abs(x * density - middle) < em * 0.7) {
          best = score
          result = middle / density
        }
      }
      start = col + 1
    }
    return result
  } catch {
    return x
  }
}

// A selection can begin or end in the middle of a PDF.js run. Measure the
// exact substring horizontally, but use PDF baselines for the vertical extent.
// The browser's font box often includes leading from the neighbouring lines.
function lineBox(line: PdfLine, lines: PdfLine[], left: number, right: number) {
  const { baseline, em } = line
  let top = baseline - em * 0.88
  let bottom = baseline + em * 0.28
  for (const other of lines) {
    if (other.left >= right || other.right <= left) continue
    const delta = other.baseline - baseline
    if (Math.abs(delta) <= 0.52 * em) continue
    if (delta < 0) top = Math.max(top, (other.baseline + other.em * 0.24 + baseline - em * 0.8) / 2)
    else bottom = Math.min(bottom, (baseline + em * 0.24 + other.baseline - other.em * 0.8) / 2)
  }
  const height = bottom - top
  return { left, top, height, width: right - left, fontSize: Math.min(em * 0.9, height * 0.84) }
}

export function selectionBoxes({ width, map }: RenderedPage, source: LineTranslation['source']): Slot[] {
  const host = map.layer.parentElement
  const { lines = [], runs, text } = map
  if (!host || sourceAt(source.paperId, source.page, text, source)?.quote !== source.quote) return []
  const bounds = host.getBoundingClientRect()
  if (!bounds.width) return []
  const scale = width / bounds.width
  const canvas = host.querySelector('canvas')
  const boxes: Slot[] = []
  for (const part of selectedLines(source, map)) {
    const line = lines.find((row) => row.start <= part.start && row.end >= part.end)
    if (!line) return []
    const marks = marksForRange(runs, part, bounds)
    const first = part.start === line.start
    const last = part.end === line.end
    if (!marks.length && !(first && last)) return []
    let x = first ? line.left : Math.min(...marks.map((r) => r.left)) * scale
    let end = last ? line.right : Math.max(...marks.map((r) => r.left + r.width)) * scale
    if (!first && /\s/.test(text[part.start - 1])) x = wordEdge(canvas, line, width, x)
    if (!last && /\s/.test(text[part.end])) end = wordEdge(canvas, line, width, end)
    const pad = Math.min(1, line.em * 0.035)
    const box = lineBox(line, lines, Math.max(0, x - pad), Math.min(width, end + pad))
    if (!(box.width > 0 && box.height > 0)) return []
    boxes.push(box)
  }
  return boxes
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const words = new Intl.Segmenter('zh', { granularity: 'word' })
const closing = /^[，。、；：！？）》】”’.,;:!?%)\]}]/u
const opening = /^[（《【“‘([{]/u
const han = /\p{Script=Han}/u
const minScale = 0.76

// Short parentheses and author/year pairs generally read as one unit.
// Semicolons in longer citation lists remain available as natural breaks.
const phrases = /[（(][^（）();；]{1,36}[）)]|[\p{L}’'-]{1,40} et al\.,? \d{4}[a-z]?/gu

function breakCosts(text: string, parts: Intl.SegmentData[]) {
  const starts = new Set(Array.from(words.segment(text), (s) => s.index))
  const inside = new Set<number>()
  for (const match of text.matchAll(phrases)) {
    for (let i = 1; i < match[0].length; i++) inside.add(match.index + i)
  }
  return parts.map(({ segment: next, index }, i) => {
    const prev = parts[i - 1]?.segment ?? ''
    if (closing.test(next) || opening.test(prev) || prev === ' ' || /^[-‑]/.test(next)) return 1000
    if (!starts.has(index) && !(han.test(prev) && han.test(next))) return 1000
    if (inside.has(index) || /^[-‑]/.test(prev)) return 100
    if (!starts.has(index)) return 2
    return /[。！？；;,.，]/u.test(prev) ? 0 : 0.45
  })
}

type Path = { end: number; cost: number; previous?: Path }

function lineCost(room: number, used: number, last: boolean) {
  if (!used) return last ? room * 0.35 : room
  const gap = (room - used) ** 2 / Math.max(1, room)
  if (used > room) return gap * 80
  if (!last) return gap
  // A short last line is natural, but avoid stranding just a word or two.
  const orphan = Math.max(0, Math.min(6, room * 0.4) - used)
  return gap * 0.04 + orphan ** 2
}

// Find breaks for the whole paragraph. Unused PDF rectangles still mask
// the source, so even a very short last fragment need not force a wrap.
function lineEnds(chars: string[], offsets: number[], costs: number[], capacity: number[]) {
  const count = chars.length
  const total = capacity.reduce((a, b) => a + b, 0)
  const scale = clamp(total / Math.max(0.01, offsets[count]), minScale, 1)
  let paths: Path[] = [{ end: 0, cost: 0 }]
  for (const room of capacity) {
    const best = new Map<number, Path>()
    for (const previous of paths) {
      const from = previous.end + Number(chars[previous.end] === ' ')
      const fits = offsets[count] - offsets[from] <= room
      for (let end = fits ? count : from; end <= count; end++) {
        const width = offsets[end] - offsets[from]
        if (width * minScale > room) break
        const penalty = end === from || end === count ? 0 : costs[end]
        const cost = previous.cost + lineCost(room, width * scale, end === count) + penalty
        if (cost < (best.get(end)?.cost ?? Infinity)) best.set(end, { end, cost, previous })
      }
    }
    // Bound the search for long passages, always retaining the furthest
    // possible break in case the remaining lines are very narrow.
    paths = Array.from(best.values()).sort((a, b) => a.cost - b.cost)
    if (paths.length > 32) {
      const furthest = paths.reduce((a, b) => (a.end > b.end ? a : b))
      paths = paths.slice(0, 31)
      if (!paths.includes(furthest)) paths.push(furthest)
    }
  }
  const overflowCost = (p: Path) => p.cost + (offsets[count] - offsets[p.end]) * 4
  let path =
    paths.find((p) => p.end === count) ?? paths.reduce((a, b) => (overflowCost(a) < overflowCost(b) ? a : b))
  if (!path.end) path = paths.reduce((a, b) => (a.end > b.end ? a : b))
  const ends: number[] = []
  while (path.previous) {
    ends.push(path.end)
    path = path.previous
  }
  return ends.reverse()
}

export function fitTranslation(text: string, boxes: Slot[], measure: (s: string) => number): Substitution[] {
  if (!boxes.length) return []
  const plain = text
    .replace(/([\p{Script=Han}，。、；：！？（-])\s*\n\s*(?=[\p{Script=Han}（）])/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim()
  const parts = Array.from(graphemes.segment(plain))
  const chars = parts.map((p) => p.segment)
  const costs = breakCosts(plain, parts)
  const offsets = [0]
  for (const ch of chars) offsets.push(offsets.at(-1)! + measure(ch))
  const capacity = boxes.map((b) => Math.max(0, b.width - 0.5) / b.fontSize)
  const ends = lineEnds(chars, offsets, costs, capacity)
  let last = ends.length - 1
  if (ends[last] < chars.length) {
    // Reserve a clickable ellipsis, even for a selection ending in a tiny sliver.
    const ellipsis = Math.max(1, measure('…'))
    while (last > 0 && capacity[last] < ellipsis * minScale) last--
    const start = ends[last - 1] ?? 0
    let end = ends[last]
    while (end > start && offsets[end] - offsets[start] + ellipsis > capacity[last] / minScale) end--
    let word = end
    while (word > start && costs[word] >= 100) word--
    ends[last] = word > start ? word : end
  }
  const rows = boxes.map((box, i) => {
    const more = i === last && ends[i] < chars.length
    const value =
      i > last
        ? ''
        : chars
            .slice(ends[i - 1] ?? 0, ends[i])
            .join('')
            .trim() + (more ? '…' : '')
    return { ...box, value, more }
  })
  // Use the same font size throughout a passage, accounting for kerning.
  // Empty masks and tiny ellipsis targets must not shrink their neighbours.
  const sizes = rows.map((r, i) => (r.value ? capacity[i] / measure(r.value) : 1))
  const ratio = clamp(Math.min(...sizes), minScale, 1)
  return rows.map((r, i) => ({ ...r, fontSize: Math.max(1, r.fontSize * Math.min(ratio, sizes[i])) }))
}
