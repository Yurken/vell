import { expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { baseForEdit, writeNoteTitle } from '../workspace/edits'
import { newNote } from '../workspace/shared'
import { bindLink, indexNotes } from './links'
import { recordView, savedView } from './noteView'
import { duplicateNote } from './recovery'
import { noteTitle, searchNotes } from './shared'

it('改名不修改旧项目，保留原有链接、正文选区和各处滚动位置', () => {
  const project = createProject('研究')
  const note = { ...newNote('# 研究方法\n实验步骤'), modified: 1 }
  const link = newNote('参见 [[研究方法]]')
  const other = newNote('无关内容')
  project.notes = [note, link, other]
  const position = { start: 2, end: 6, backward: true, top: 78, previewTop: 120, listTop: 560 }
  recordView(project, note.id, note.modified, position)
  const before = structuredClone(project)
  const rename = writeNoteTitle(note.id, '抽样方法', indexNotes(project.notes))
  const next = baseForEdit(project, rename)
  rename(next)

  const [renamed, ref] = next.notes
  expect(project).toStrictEqual(before)
  expect(renamed).not.toBe(note)
  expect(ref).not.toBe(link)
  expect(next.notes[2]).toBe(other)
  expect(renamed.text).toBe(note.text)
  expect(noteTitle(renamed)).toBe('抽样方法')
  expect(renamed.modified).toBeGreaterThan(note.modified)
  expect(savedView(next, renamed)).toEqual({ id: note.id, modified: renamed.modified, ...position })
  expect(ref.text).toBe(link.text)
  const index = indexNotes([...next.notes, newNote('# 研究方法')])
  expect(index.resolve(ref, '研究方法')).toEqual([renamed])
  expect(index.backlinks.get(renamed.id)).toEqual([ref])
})

it('独立标题参与搜索，清空后恢复正文推导的标题', () => {
  const project = createProject('研究')
  const note = { ...newNote('# 默认标题\n#待复核'), title: '复现 A32' }
  project.notes = [note, newNote('复现 A32'), newNote('#待复核')]
  const index = indexNotes(project.notes)
  expect(searchNotes(project.notes, [], '复现 ａ３２ #待复核', index)).toEqual([note])
  const clear = writeNoteTitle(note.id, '', index)
  const next = baseForEdit(project, clear)
  clear(next)
  expect(noteTitle(next.notes[0])).toBe('默认标题')
  expect(next.notes[0].text).toBe(note.text)
  expect(searchNotes(next.notes, [], '复现 A32')).toEqual([project.notes[1]])
  expect(noteTitle(note)).toBe('复现 A32')
})

it('重复复制时递增副本标题，独立保留摘录来源和出站链接，排除文件名、版本与置顶', () => {
  const project = createProject('研究')
  const original = newNote('参见 [[数据]]', { paperId: 'pdf', page: 3, quote: '原文' })
  original.title = '分析'
  original.fileName = '旧文件.md'
  original.pinned = true
  original.versions = [{ id: 'v', text: '旧稿', created: 1 }]
  const target = newNote('# 数据')
  bindLink(original, '数据', target.id)
  project.notes = [original, target, newNote('# 数据')]
  duplicateNote(project, original.id)
  duplicateNote(project, original.id)

  const [second, first] = project.notes
  expect(new Set([original.id, first.id, second.id]).size).toBe(3)
  expect([noteTitle(first), noteTitle(second)]).toEqual(['分析 · 副本', '分析 · 副本 2'])
  expect(project.noteId).toBe(second.id)
  const index = indexNotes(project.notes)
  for (const copy of [first, second]) {
    expect(copy.text).toBe(original.text)
    expect(copy.source).toEqual(original.source)
    expect(copy.source).not.toBe(original.source)
    expect(copy.wikiTargets?.[0]).not.toBe(original.wikiTargets?.[0])
    expect(index.resolve(copy, '数据')).toEqual([target])
    expect(copy.fileName).toBeUndefined()
    expect(copy.versions).toBeUndefined()
    expect(copy.pinned).toBeUndefined()
  }
})
