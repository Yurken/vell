import { expect, it } from 'vitest'
import { pageRows, readingPosition, rowAt, scalePoint, scrollTarget } from './pageRows'

it('keeps one scroll range across rotated sheets and a final single sheet', () => {
  const ratios = new Map([
    [1, 1.5],
    [2, 0.5],
    [4, 2],
  ])
  const book = pageRows(5, 400, true, ratios)
  expect(book.heightOf(2)).toBe(200)
  expect(book.rowFor(2)).toBe(book.rowFor(1))
  expect(book.rowFor(3).height).toBe(800)
  expect(book.rowFor(5).pages).toEqual([5])
  expect(book.height).toBe(2000 + 2 * book.gap)
  expect(rowAt(book.rows, -24)).toBe(0)
  expect(rowAt(book.rows, book.rowFor(3).top)).toBe(1)
  expect(rowAt(book.rows, book.height + 24)).toBe(2)
  expect(readingPosition(book, 0, 600, 2).page).toBe(2)
  expect(readingPosition(book, book.rowFor(3).top, 600, 2).page).toBe(3)
})

it('restores the same point after replacing estimated heights, including at an exact page boundary', () => {
  const book = pageRows(
    150,
    700,
    false,
    new Map([
      [1, 2.5],
      [102, 0.75],
    ]),
  )
  const row = book.rowFor(102)
  expect(scrollTarget(book, 1, 0, 24, 800)).toBe(0)
  expect(scrollTarget(book, 102, 0, 24, 800)).toBe(row.top)
  for (const y of [row.top - 264, row.top + 115]) {
    const position = readingPosition(book, y - 24, 800, 101)
    expect(position.page).toBe(102)
    expect(scrollTarget(book, position.page, position.fraction, 24, 800)).toBeCloseTo(y)
  }
})

it('zooms around the point on the right page without scaling the gutter or page gaps', () => {
  const sizes = new Map([[1, 1.5]])
  const before = pageRows(6, 400, true, sizes)
  const after = pageRows(6, 600, true, sizes)
  const point = scalePoint(before, after, before.width - 80, before.rowFor(4).top + 150)
  expect(point.x).toBe(after.width - 120)
  expect(point.y).toBe(after.rowFor(4).top + 225)
})
