import { expect, test } from 'vitest'
import { pairLines, parsePatch } from './patch'

test('行内与并排差异保留两侧行号、跨区块偏移和文件边界', () => {
  const { lines, added, removed } = parsePatch(
    [
      'diff --git a/a.py b/a.py',
      'index 1..2',
      '--- a/a.py',
      '+++ b/a.py',
      '@@ -1,3 +1,2 @@',
      ' context',
      '-before',
      '-old',
      '+new',
      '@@ -30 +29,2 @@',
      ' x',
      '+++more',
      'diff --git a/b b/b',
      'Binary files a/b and b/b differ',
    ].join('\n'),
  )
  expect([added, removed]).toEqual([2, 2])
  expect(lines[0]).toMatchObject({ kind: 'file', text: 'a.py' })
  const pairs = pairLines(lines)
  expect(pairs[2]).toMatchObject({ left: { old: 1 }, right: { next: 1 } })
  expect(pairs[3]).toMatchObject({ left: { old: 2 }, right: { next: 2 } })
  expect(pairs[4]).toMatchObject({ left: { old: 3 }, right: undefined })
  expect(pairs[6]).toMatchObject({ left: { old: 30 }, right: { next: 29 } })
  expect(pairs[7]).toMatchObject({ left: undefined, right: { next: 30, text: '+++more' } })
  expect(pairs.at(-1)?.left?.kind).toBe('meta')
})
