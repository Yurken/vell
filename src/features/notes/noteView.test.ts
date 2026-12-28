import { expect, test } from 'vitest'
import { createProject } from '../../shared/model'
import { baseForEdit, editNoteView, writeNote } from '../workspace/edits'
import { indexNotes } from './links'
import { recordView, savedView } from './noteView'
function setup() {
  const p = createProject('研究')
  p.notes = Array.from({ length: 1000 }, (_, i) => ({ id: 'n' + i, text: '内部笔记 ' + i, modified: i + 1 }))
  return p
}
test('保存选区使用浅编辑，不修改旧数组或笔记内容，滚动不会覆盖其他位置', () => {
  const p = setup(),
    n = p.notes[1]
  recordView(p, n.id, n.modified, { start: 1, end: 5, backward: true, top: 52, listTop: 1007 })
  const write = editNoteView(n.id, n.modified, { previewTop: 8 })
  const next = baseForEdit(p, write)
  write(next)
  expect(next.notes).toBe(p.notes)
  expect(next.noteViews).not.toBe(p.noteViews)
  expect(p.noteViews?.[0].previewTop).toBeUndefined()
  expect(next.noteViews?.[0]).toEqual({
    id: n.id,
    modified: n.modified,
    start: 1,
    end: 5,
    backward: true,
    top: 52,
    listTop: 1007,
    previewTop: 8,
  })
  expect(JSON.stringify(next.noteViews)).not.toContain('内部笔记')
})
test('内容变更失效，迟到滚动不覆盖新正文和光标，超界自动限制', () => {
  const p = setup(),
    n = p.notes[2]
  recordView(p, n.id, n.modified, { start: -1, end: 100, top: Infinity, listTop: 57 })
  expect(savedView(p, n)).toMatchObject({ start: 0, end: n.text.length, top: 0 })
  const change = writeNote(n.id, '新内容', indexNotes(p.notes), false, undefined, {
    start: 2,
    end: 2,
    top: 30,
  })
  const next = baseForEdit(p, change)
  change(next)
  recordView(next, n.id, n.modified, { start: 0, top: 800 })
  expect(savedView(next, next.notes[2])).toMatchObject({ start: 2, end: 2, top: 30, listTop: 57 })
  expect(savedView(next, { ...n, modified: 55 })).toMatchObject({ start: 0, end: 0, top: 0 })
})
test('仅保留最近一百条，删除的笔记不接收延后事件', () => {
  const p = setup()
  for (const n of p.notes) recordView(p, n.id, n.modified, { top: 12 })
  expect(p.noteViews).toHaveLength(100)
  expect(p.noteViews?.at(-1)?.id).toBe('n900')
  expect(p.noteViews?.[0].id).toBe('n999')
  const removed = p.notes.pop()!
  recordView(p, removed.id, removed.modified, { top: 40 })
  expect(p.noteViews?.[0].top).toBe(12)
})
