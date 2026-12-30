import { tooComplex, type Raster } from './traceFrames'

// A local palette of flat paper colours and a separate palette of pens.
// This keeps reverse type on coloured headings, pale fills, formulas and
// crossing lines apart without storing a bitmap in the diagram.
type RGB = [number, number, number]
type Swatch = { rgb: RGB; count: number }
type Palette = Map<number, Swatch>
type Paint = { rgb: RGB; pixels: number[] }

function sample(counts: Palette, r: number, g: number, b: number) {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
  const old = counts.get(key)
  if (!old) counts.set(key, { rgb: [r, g, b], count: 1 })
  else {
    old.count++
    old.rgb[0] += r
    old.rgb[1] += g
    old.rgb[2] += b
  }
}

function distance(r: number, g: number, b: number, [a, c, d]: RGB) {
  return (a - r) ** 2 + (c - g) ** 2 + (d - b) ** 2
}

function palette(counts: Palette, initial: RGB[], tolerance: number): Paint[] {
  const colors = initial.slice()
  for (const { count, rgb } of [...counts.values()].sort((a, b) => b.count - a.count)) {
    if (colors.length === 32 || count < 15) break
    const color = rgb.map((c) => Math.round(c / count)) as RGB
    if (colors.every((c) => distance(...color, c) > tolerance ** 2)) colors.push(color)
  }
  return colors.map((rgb) => ({ rgb, pixels: [] }))
}

function nearest(paints: Paint[], r: number, g: number, b: number) {
  let best = 0,
    error = Infinity
  for (let i = 0; i < paints.length; i++) {
    const d = distance(r, g, b, paints[i].rgb)
    if (d < error) {
      best = i
      error = d
    }
  }
  return best
}

function paperColors({ data, width, height }: Raster) {
  const size = width * height
  const seeds = new Uint8Array(size)
  const counts: Palette = new Map()
  const offsets = [2, -2, width * 2, -width * 2, width + 1, width - 1, 1 - width, -width - 1]
  // Select interiors, excluding glyphs and antialiased boundaries.
  for (let y = 2; y < height - 2; y++) {
    pixel: for (let x = 2; x < width - 2; x++) {
      const k = y * width + x,
        i = k * 4
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2]
      if (Math.max(r, g, b) < 85) continue
      for (const offset of offsets) {
        const j = (k + offset) * 4
        if (Math.abs(r - data[j]) + Math.abs(g - data[j + 1]) + Math.abs(b - data[j + 2]) > 12) continue pixel
      }
      seeds[k] = 1
      if (Math.min(r, g, b) < 253) sample(counts, r, g, b)
    }
  }
  const paints = palette(counts, [[255, 255, 255]], 8)
  const queue = new Int32Array(size)
  const labels = new Uint8Array(size)
  let tail = 0
  for (let k = 0; k < size; k++) {
    if (!seeds[k]) continue
    const i = k * 4,
      r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    if (Math.min(r, g, b) < 253) labels[k] = nearest(paints, r, g, b)
    if (!seeds[k - 1] || !seeds[k + 1] || !seeds[k - width] || !seeds[k + width]) queue[tail++] = k
  }
  // Fill through ink from the closest uniform area. All pixels enter the
  // queue at most once, including on pages with thousands of characters.
  function grow(k: number, paint: number) {
    if (seeds[k]) return
    queue[tail++] = k
    labels[k] = paint
    seeds[k] = 1
  }
  for (let head = 0; head < tail; head++) {
    const k = queue[head],
      paint = labels[k]
    if (k % width) grow(k - 1, paint)
    if ((k + 1) % width) grow(k + 1, paint)
    if (k >= width) grow(k - width, paint)
    if (k < size - width) grow(k + width, paint)
  }
  return { paints, labels }
}

export function colorLayers(image: Raster) {
  const { data, width, height } = image
  const { paints, labels } = paperColors(image)
  const size = width * height
  const contrast = new Uint8Array(size)
  const tone = new Uint8Array(size)
  const counts: Palette = new Map()
  const core = new Int32Array(size)
  for (let k = 0; k < size; k++) {
    const i = k * 4
    const label = labels[k]
    if (label) paints[label].pixels.push(k)
    const [r, g, b] = paints[label].rgb
    const dr = r - data[i],
      dg = g - data[i + 1],
      db = b - data[i + 2]
    contrast[k] = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db))
    const saturated = Math.max(dr, dg, db) - Math.min(dr, dg, db) > 0.32 * contrast[k]
    tone[k] = dr + dg + db < 0 ? 1 : saturated ? 2 : 0
  }
  let detail = 0
  for (let k = 0; k < size; k++) {
    if (contrast[k] < 16) continue
    if (++detail > 800000) throw Error(tooComplex)
    let peak = k
    const x = k % width
    for (
      let row = Math.max(0, Math.floor(k / width) - 2);
      row <= Math.min(height - 1, Math.floor(k / width) + 2);
      row++
    ) {
      for (let j = row * width + Math.max(0, x - 2); j <= row * width + Math.min(width - 1, x + 2); j++) {
        if (labels[k] === labels[j] && tone[k] === tone[j] && contrast[j] > contrast[peak]) peak = j
      }
    }
    core[k] = peak
    const i = peak * 4
    sample(counts, data[i], data[i + 1], data[i + 2])
  }
  const pens = palette(
    counts,
    [
      [0, 0, 0],
      [255, 255, 255],
    ],
    48,
  )
  const alpha = new Float32Array(size)
  for (let k = 0; k < size; k++) {
    if (contrast[k] < 16) continue
    const i = core[k] * 4
    const neutral = !tone[k] && contrast[core[k]] >= 145
    const pen = neutral ? pens[0] : pens[nearest(pens, data[i], data[i + 1], data[i + 2])]
    const [r, g, b] = paints[labels[k]].rgb
    const span = Math.max(
      contrast[core[k]],
      Math.abs(r - pen.rgb[0]),
      Math.abs(g - pen.rgb[1]),
      Math.abs(b - pen.rgb[2]),
    )
    alpha[k] = Math.min(1, contrast[k] / span)
    pen.pixels.push(k)
  }
  return [
    ...paints.slice(1).map((paint) => ({ ...paint, alpha: undefined })),
    ...pens.map((paint) => ({ ...paint, alpha })),
  ]
}
