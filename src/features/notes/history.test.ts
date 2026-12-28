import { describe, it, expect } from 'vitest'
import { createProject, newBlock } from '../../shared/model'
import { newNote } from '../workspace/shared'
import { changeText, restoreVersion, sameContent, saveVersion } from './history'
import { anchorAll, bindLink, indexNotes, linkFor, noteLinks } from './links'
import { impact, moveToTrash, notePayload, pickedNotes, recoverNote } from './recovery'

const source = { paperId: 'study', page: 7, quote: '原句', start: 8, end: 10 }
describe('笔记版本与恢复', () => {
  it('保留手动版本、草稿和原始出处，恢复时保留当前草稿和链接身份', () => {
    const p = createProject('笔记')
    const note = newNote('# 初稿\n[[证据]]', source),
      target = newNote('# 证据')
    p.notes = [note, target]
    anchorAll(p.notes)
    const saved = saveVersion(note, '第一版')
    changeText(p, note.id, '# 改稿', indexNotes(p.notes), true)
    expect(note.versions).toHaveLength(1)
    expect(note.wikiTargets).toEqual([])
    const updated = note.text
    changeText(p, target.id, '# 改名后', indexNotes(p.notes), true)
    expect(restoreVersion(p, note.id, saved.id)).toBe(true)
    expect(indexNotes(p.notes).resolve(note, '证据')).toEqual([target])
    expect(sameContent(note, saved)).toBe(true)
    expect(note.source).toBe(source)
    expect(note.versions?.[0]).toMatchObject({ text: updated, automatic: true })
    expect(restoreVersion(p, note.id, note.versions![0].id)).toBe(true)
    expect(note.text).toBe(updated)
    expect(restoreVersion(p, note.id, 'missing')).toBe(false)
  })
  it('自动草稿去重和限量不会丢掉手动保存的内容', () => {
    const note = newNote('起点')
    saveVersion(note, '里程碑')
    for (let i = 0; i < 40; i++) {
      note.text = '修订 ' + i
      saveVersion(note, '', true)
      saveVersion(note, '', true)
    }
    expect(note.versions).toHaveLength(13)
    expect(note.versions?.at(-1)?.label).toBe('里程碑')
    expect(note.versions?.[0].text).toBe('修订 39')
    note.text = 'n'.repeat(2000001)
    saveVersion(note, '', true)
    expect(note.versions).toHaveLength(2)
  })
  it('自动保护旧项目的唯一关联，改名和删除后无法误连另一条同名笔记', () => {
    const p = createProject('测试')
    const from = newNote('# 目录\n[[线索]]'),
      to = newNote('# 线索\n原稿')
    p.notes = [from, to]
    changeText(p, to.id, '# 已改标题', indexNotes(p.notes), true)
    const other = newNote('# 线索\n同名的另一条')
    p.notes.push(other)
    expect(indexNotes(p.notes).resolve(from, '线索')).toEqual([to])
    expect(moveToTrash(p, to.id)).toBe(true)
    expect(indexNotes(p.notes).resolve(from, '线索')).toEqual([])
    expect(recoverNote(p, to.id)).toBe(true)
    expect(recoverNote(p, to.id)).toBe(false)
    expect(p.notes[1].id).toBe(to.id)
    expect(indexNotes(p.notes).resolve(from, '线索')).toEqual([to])
  })
  it('删除未确认的同名目标后仍须选择，指定后另插入同名链接不会改写前一条', () => {
    const p = createProject('测试')
    const a = newNote('# 甲\n[[同名]]'),
      b = newNote('# 同名\nB'),
      c = newNote('# 同名\nC')
    p.notes = [a, b, c]
    expect(impact(p, b).possible).toEqual(['甲'])
    moveToTrash(p, b.id)
    expect(indexNotes(p.notes).resolve(a, '同名')).toEqual([])
    expect(a.ambiguousLinks).toEqual(['同名'])
    bindLink(a, '同名', c.id)
    recoverNote(p, b.id)
    const link = linkFor(a, b)
    changeText(p, a.id, a.text + link.markup, indexNotes(p.notes), true, { title: link.title, id: b.id })
    const index = indexNotes(p.notes)
    expect(noteLinks(a).links).toHaveLength(2)
    expect(index.resolve(a, '同名')).toEqual([c])
    expect(index.resolve(a, link.title)).toEqual([b])
  })
  it('区分使用关系和相同出处，删除后文稿、版本和送审稿不变', () => {
    const p = createProject('测试')
    const a = newNote('# 目录\n[[试验]]'),
      target = newNote('# 试验\n结论', source)
    p.notes = [a, target]
    anchorAll(p.notes)
    saveVersion(a, '第一版')
    expect(impact(p, target).versions).toEqual(['目录 · 1 个版本'])
    const block = { ...newBlock('结论'), noteId: target.id, source }
    const v = { title: '标题', label: '冻结版', id: 'f', created: 1, blocks: [block] }
    p.drafts[0].title = '主稿'
    p.drafts[0].blocks = [block, { ...newBlock('原句'), source }]
    p.drafts[0].versions = [v]
    p.submissions = [
      {
        id: 's',
        venue: 'Conf',
        draftId: p.drafts[0].id,
        deadline: '',
        status: '已投稿',
        comments: [],
        snapshot: v,
      },
    ]
    const before = structuredClone(p.drafts)
    expect(impact(p, target)).toMatchObject({
      links: ['目录'],
      drafts: ['主稿 · 第 1 段', '主稿 · 冻结版 · 第 1 段', 'Conf · 送审稿 · 第 1 段'],
      shared: ['主稿 · 第 2 段'],
    })
    moveToTrash(p, target.id)
    expect(p.drafts).toEqual(before)
    expect(p.submissions[0].snapshot?.blocks[0].noteId).toBe(target.id)
  })
  it('按勾选顺序交付笔记并保留独立引文', () => {
    const p = createProject('测试')
    const a = newNote('自己的结论', source),
      b = newNote('后续计划')
    p.notes = [a, b]
    const picked = pickedNotes(p, new Set([b.id, 'missing', a.id]))
    expect(notePayload(picked)).toEqual({
      text: '',
      items: [
        { text: b.text, noteId: b.id },
        { text: a.text, noteId: a.id, source },
      ],
    })
    expect(notePayload([a])).toEqual({ text: a.text, noteId: a.id, source })
  })
})
