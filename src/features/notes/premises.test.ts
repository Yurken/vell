import { expect, test } from 'vitest'
import { createProject, type Source } from '../../shared/model'
import { projectTool } from '../assistant/projectTools'
import { readerReferences } from '../reader/references'
import { links } from '../research/shared'
import { projectPassages } from '../search/corpus'
import { literalResolver } from '../search/transfer'
import { find } from '../workspace/find'
import { createPaper, newNote } from '../workspace/shared'
import { restoreVersion } from './history'
import { savedView } from './noteView'
import { changePremise, maxScope, undoPremiseChange } from './premises'
import { duplicateNote, moveToTrash, notePayload, recoverNote } from './recovery'
import { noteMarkdown, searchNotes, toAssistant } from './shared'

const paperId = 'a'.repeat(64)
const claim = { paperId, page: 8, quote: '任意两个范数等价。' }
const premise = { paperId, page: 1, quote: '空间有限维', start: 0, end: 5 }
const scope = '只在第二节内'
function setup() {
  const p = createProject('数学笔记')
  p.papers.push(createPaper(paperId, '泛函分析.pdf', 120))
  const note = newNote('范数等价定理', claim)
  p.notes.push(note)
  const add = (source: Source, detail = scope) =>
    changePremise(p, { action: 'add', noteId: note.id, source, scope: detail })
  return { p, note, add }
}

test('区分同页重复句的具体位置，拒绝跨文献、自引、不完整选区和失效的修改', () => {
  const { p, add, note } = setup()
  const before = structuredClone(note)
  for (const bad of [
    claim,
    { ...premise, page: 0 },
    { ...premise, start: undefined },
    { ...premise, paperId: 'b'.repeat(64) },
    { ...premise, rect: { x: 0, y: 0, w: 1, h: 1 } },
  ])
    expect(() => add(bad)).toThrow()
  expect(() => add(premise, '长'.repeat(maxScope + 1))).toThrow()
  expect(note).toEqual(before)
  const first = add(premise)
  expect(() => add(premise)).toThrow(/已关联/)
  expect(() => add({ paperId, page: 1, quote: '空间 有限维' })).toThrow(/已关联/)
  add({ ...premise, start: 8, end: 13 })
  expect(() =>
    changePremise(p, {
      action: 'remove',
      noteId: note.id,
      premiseNumber: 1,
      expectedModified: first.modified,
    }),
  ).toThrow(/最新/)
  expect(note.premises).toHaveLength(2)
  p.papers = []
  expect(() => add({ ...premise, page: 2 })).toThrow(/恢复/)
})

test('引用独立保存，解除可原位撤销，版本、复制和回收站保留前提与范围', () => {
  const { p, note, add } = setup()
  const original = newNote('前提笔记', { ...premise })
  p.notes.push(original)
  p.noteViews = [{ id: note.id, modified: note.modified, start: 1, end: 2, top: 30 }]
  add(original.source!)
  original.source!.quote = '其他内容'
  moveToTrash(p, original.id)
  const previous = structuredClone(note)
  const removed = changePremise(p, {
    action: 'remove',
    noteId: note.id,
    premiseNumber: 1,
    expectedModified: note.modified,
  })
  expect(note.premises).toBeUndefined()
  const linked = note.versions![0].id
  undoPremiseChange(p, previous, removed.modified)
  expect(() => undoPremiseChange(p, previous, removed.modified)).toThrow(/已更新/)
  expect(savedView(p, note)).toMatchObject({ start: 1, end: 2, top: 30 })
  expect(note.premises).toEqual([{ source: premise, scope }])
  duplicateNote(p, note.id)
  const copy = p.notes[0]
  changePremise(p, {
    action: 'edit',
    noteId: note.id,
    scope: '',
    premiseNumber: 1,
    expectedModified: note.modified,
  })
  expect(note.premises?.[0].scope).toBeUndefined()
  expect(copy.premises?.[0].scope).toBe(scope)
  expect(restoreVersion(p, note.id, linked)).toBe(true)
  expect(moveToTrash(p, note.id)).toBe(true)
  expect(recoverNote(p, note.id)).toBe(true)
  expect(p.notes.find((n) => n.id === note.id)?.premises).toEqual([{ source: premise, scope }])
})

test('前提可检索、关联证据并反查主张，文稿仅插入所写笔记，助手和导出保留上下文', () => {
  const { p, note, add } = setup()
  add(premise)
  expect(searchNotes(p.notes, p.papers, '有限维 第二节')).toEqual([note])
  const hit = find(p, '有限维').find((row) => row.noteId === note.id)!
  expect(literalResolver(p)(hit, '有限维')?.extraSources).toEqual([premise])
  expect(projectPassages(p, 'notes')[0].material.text).toContain(scope)
  expect(links(p).map((l) => l.source)).toEqual([claim, premise])
  expect(readerReferences(p, paperId, 8).find((r) => r.page === 1)?.hit.noteId).toBe(note.id)
  expect(notePayload([note])).toMatchObject({ text: note.text, source: claim, extraSources: [premise] })
  expect(toAssistant([note]).materials[0]).toMatchObject({
    source: claim,
    extraSources: [premise],
    text: expect.stringMatching(/主张原文 · 第 8 页[^]*前提 1 · 第 1 页[^]*第二节/),
  })
  note.text = claim.quote
  const md = noteMarkdown(note, p.papers)
  expect(md.split(claim.quote)).toHaveLength(2)
  expect(md).toContain('> ' + premise.quote)
  expect(md).toContain('适用范围（笔记） · ' + scope)
})

test('按段读取只返回本次完整可见的原文锚点，遮蔽部分和已移除的文献不增加引用', async () => {
  const { p, add } = setup()
  add(premise)
  add({ ...premise, page: 2, quote: 'password: redacted' })
  const read = (offset = 0) =>
    projectTool(p, 'read_project', { id: 'note:1', offset }, new AbortController().signal)
  const res = await read()
  const text = (res.result as { text: string }).text
  expect(text).not.toContain('redacted')
  expect(res.sources).toEqual([claim, premise])
  expect((await read(text.indexOf(premise.quote))).sources).toEqual([premise])
  expect((await read(text.indexOf(premise.quote) + 1)).sources).toBeUndefined()
  p.papers = []
  const detached = await read()
  expect(detached.sources).toBeUndefined()
  expect(JSON.stringify(detached.result)).not.toContain(premise.quote)
})
