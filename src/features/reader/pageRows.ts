import { gutter } from './spread'
import { clamp } from './shared'

export type PageRow = { first: number; top: number; height: number; pages: number[] }

// Reserve the full scroll range without loading the whole PDF. Most papers
// have one page size, but a rotated figure can change an individual row.
export function pageRows(count: number, width: number, paired: boolean, ratios: Map<number, number>) {
  const estimate = ratios.values().next().value ?? Math.SQRT2
  const heightOf = (page: number) => width * (ratios.get(page) ?? estimate)
  const gap = paired ? 32 : gutter
  const columns = paired ? 2 : 1
  const rows: PageRow[] = []
  let top = 0
  for (let n = 1; n <= count; n += columns) {
    const pages = paired && n < count ? [n, n + 1] : [n]
    const height = Math.max(...pages.map(heightOf))
    rows.push({ first: n, top, height, pages })
    top += height + gap
  }
  return {
    rows,
    columns,
    gap,
    heightOf,
    width: paired ? 2 * width + gutter : width,
    sheetWidth: width,
    height: top - gap,
    rowFor: (page: number) => rows[Math.floor((page - 1) / columns)],
  }
}

export type Book = ReturnType<typeof pageRows>

// Use the same line to report the current page, restore it and locate hits.
export const readingLine = (height: number) => height * 0.36

export function scrollTarget(book: Book, page: number, fraction: number, inset: number, height: number) {
  const row = book.rowFor(page)
  if (!fraction) return row.top
  return inset + row.top + fraction * (row.height + book.gap) - readingLine(height)
}

export function rowAt(rows: PageRow[], offset: number) {
  let low = 0
  let high = rows.length
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (rows[mid].top <= offset) low = mid
    else high = mid
  }
  return low
}

// Scroll offsets are relative to the book (without the pane's padding).
// Keep a point inside the same PDF page fixed when its size or earlier rows change.
export function scalePoint(before: Book, after: Book, x: number, y: number) {
  const row = before.rows[rowAt(before.rows, y)]
  const next = after.rowFor(row.first)
  const column = row.pages.length === 1 ? (before.columns - 1) / 2 : x > before.width / 2 ? 1 : 0
  const left = column * (before.sheetWidth + gutter)
  return {
    x: column * (after.sheetWidth + gutter) + ((x - left) * after.sheetWidth) / before.sheetWidth,
    y: next.top + ((y - row.top) * next.height) / row.height,
  }
}

export function readingPosition(book: Book, offset: number, height: number, page: number) {
  const line = offset + readingLine(height)
  const row = book.rows[rowAt(book.rows, line)]
  return {
    page: row.pages.includes(page) ? page : row.first,
    // Zero is reserved for explicit jumps to the top of the page.
    fraction: clamp((line - row.top) / (row.height + book.gap), Number.EPSILON, 1),
  }
}
