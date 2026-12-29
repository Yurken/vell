import { expect, test } from 'vitest'
import { createProject, currentDraft, newDraft } from '../../shared/model'
import { passageTarget } from './passageTarget'

test('跳至另一稿的待修订内容时首次聚焦就选中完整区间，版本来自目标稿而非当前稿', () => {
  const p = createProject('论文')
  const d = newDraft()
  d.modified = 124
  const b = d.blocks[0]
  b.text = '结果 🎯TODO'
  p.drafts.push(d)
  const hit = {
    tab: 'write' as const,
    draftId: d.id,
    category: '占位符',
    title: '检查',
    passage: { blockId: b.id, offset: b.text.indexOf('TODO'), length: 4 },
  }
  const target = passageTarget(p, hit)
  expect(target?.cursor).toEqual({ blockId: b.id, offset: 5, end: 9, selectionAt: 124 })
  expect(target?.text).toBe(b.text)
  expect(currentDraft(p)).not.toBe(d)
  expect(d.cursor?.end).toBeUndefined()
  for (const length of [-1, 0, 5, Infinity])
    expect(passageTarget(p, { ...hit, passage: { ...hit.passage, length } })?.cursor.end).toBeUndefined()
  expect(passageTarget(p, { ...hit, draftId: 'removed' })?.cursor.end).toBeUndefined()
})
