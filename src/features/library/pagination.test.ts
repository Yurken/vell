import { expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { firstPage, matchingTopics, pageOf } from './pagination'
import { topicIndex } from './topics'

it('resolves page anchors at 51, 501 and 2500, falling back for removed IDs', () => {
  const rows = Array.from({ length: 2500 }, (_, i) => String(i + 1))
  for (const [key, page, first] of [
    ['51', 2, '51'],
    ['501', 11, '501'],
    ['2500', 50, '2451'],
    ['gone', 1, '1'],
  ] as const) {
    const result = pageOf(rows, key, (id) => id)
    expect(result.page).toBe(page)
    expect(result.visible[0]).toBe(first)
    expect(result.visible).toHaveLength(50)
  }
  expect(pageOf([], undefined, (x) => x)).toEqual({ page: 1, visible: [] })
})
it('uses the chosen page size when locating a paper and keeps the short final page', () => {
  const rows = Array.from({ length: 55 }, (_, i) => String(i + 1))
  for (const [size, page, first, length] of [
    [10, 6, '51', 5],
    [20, 3, '41', 15],
    [50, 2, '51', 5],
    [100, 1, '1', 55],
  ] as const) {
    const result = pageOf(rows, '52', (id) => id, size)
    expect(result.page).toBe(page)
    expect(result.visible[0]).toBe(first)
    expect(result.visible).toHaveLength(length)
  }
})
it('resets only the scope whose filter changed', () => {
  const p = createProject('新课题')
  p.libraryPage = { papers: 'paper', matrix: 'cell', left: 78, size: 20 }
  p.scrolls = { papers: 300, matrix: 45 }
  firstPage(p)
  expect(p.libraryPage).toEqual({ matrix: 'cell', left: 78, size: 20 })
  expect(p.scrolls).toEqual({ papers: 0, matrix: 45 })
})
it('matches topic path terms even in folded branches, without changing the tree', () => {
  const rows = topicIndex([
    { id: 'a', name: '文献', entryIds: [] },
    { id: 'b', parentId: 'a', name: 'PDF', entryIds: [] },
  ]).rows
  const collapsed = new Set(['a'])
  expect(matchingTopics(rows, collapsed, '')).toEqual([rows[0]])
  expect(matchingTopics(rows, collapsed, 'ｐｄｆ 文献')).toEqual([rows[1]])
  expect(collapsed.has('a')).toBe(true)
})
