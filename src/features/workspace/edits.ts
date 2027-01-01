import type { EditProject, Project, Tab, Message, Paper, Draft, MindMap } from '../../shared/model'
import { rememberRun } from './recentRuns'
import { recordView } from '../notes/noteView'
import type { NoteView } from '../../shared/model'
import { changeText } from '../notes/history'
import { noteTitle } from '../notes/markdown'
import { anchorAll, type NoteIndex } from '../notes/links'
import { navigate, remember, travel, type Location } from './shared'
import { markTyping } from '../writing/history'
import { hasTexFile, mainFile, texCursor } from '../writing/texPosition'
import { updateTexFile } from '../writing/texFiles'
import { editSource, renameSource, type SourceView } from '../writing/sourceDocument'

type Change = Parameters<EditProject>[0]
// Only the operations in this file can request a shallow project. They replace
// each object they touch. General edits continue to run on a fully isolated copy.
const scoped = Symbol('scoped')
const local = (change: Change) => Object.assign(change, { [scoped]: true })
export const baseForEdit = (p: Project, change: Change): Project =>
  scoped in change ? { ...p } : structuredClone(p)

type PositionFields = Partial<Omit<NoteView, 'id' | 'modified'>>
export const editNoteView = (id: string, updated: number, fields: PositionFields) =>
  local((p) => {
    recordView(p, id, updated, fields)
  })
export const visitRun = (id: string) => local((p) => rememberRun(p, id))
export const selectNote = (id?: string) =>
  local((p) => {
    p.noteId = id
  })
export const editResearchQuestion = (text: string) =>
  local((p) => {
    p.question = text
  })
export const selectMindNode = (mapId: string, nodeId?: string) =>
  local((p) => {
    if (p.view !== 'mindmap' || (p.mindMapId && p.mindMapId !== mapId)) return
    p.mindMapId = mapId
    p.mindNodeId = nodeId
  })
export const writeMindMap = (map: MindMap) =>
  local((p) => {
    p.mindMaps = p.mindMaps?.map((previous) => (previous.id === map.id ? map : previous))
  })
export const writePlot = (plot: NonNullable<Project['plots']>[number]) =>
  local((p) => {
    p.plots = p.plots?.map((item) => (item.id === plot.id ? plot : item))
  })
export const setLibraryPage = (tab: 'papers' | 'matrix', id: string | undefined, left?: number) =>
  local((p) => {
    p.libraryPage = { ...p.libraryPage, [tab]: id, ...(left === undefined ? {} : { left }) }
  })
export const setLibraryPageSize = (size: number, papers: string) =>
  local((p) => {
    p.libraryPage = { ...p.libraryPage, size, papers }
  })
export const changeLocation = (to: Location, from: Location) =>
  local((p) => {
    if (navigate(p, to)) remember(p, from)
  })
export const followHistory = (dir: 'back' | 'forward', done: (target?: Location) => void) =>
  local((p) => done(travel(p, dir)))
export const scrollView = (tab: Tab, offset: number) =>
  local((p) => {
    p.scrolls = { ...p.scrolls, [tab]: offset }
  })
// Only persist the restriction. The attachments and their grants stay in the live composer.
export const limitQuestion = (session: string) =>
  local((p) => {
    if (p.sessionId === session && p.assistantDraft?.trim()) p.assistantDraftOnly = true
  })
export const editQuestion = (text: string, hasScope = false) =>
  local((p) => {
    p.assistantDraft = text
    if (!text.trim()) delete p.assistantDraftOnly
    else if (hasScope) p.assistantDraftOnly = true
  })
export const editFilter = (text: string) =>
  local((p) => {
    p.noteFilter = text
  })

export const streamingReply = (session: string, id: string, write: (m: Message) => void) =>
  local((p) => {
    if (p.sessionId !== session) return
    const i = p.messages.findIndex((m) => m.id === id)
    if (!p.messages[i]?.busy) return
    const message = structuredClone(p.messages[i])
    write(message)
    p.messages = p.messages.slice()
    p.messages[i] = message
  })

type Position = Partial<Pick<Paper, 'page' | 'scroll' | 'zoom' | 'spread'>>
export const readerPosition = (id: string, split: boolean, fields: Position) =>
  local((p) => {
    const key = split ? 'split' : 'peek'
    const view = p[key]
    if (view?.paperId === id) {
      const next = { ...view, ...fields }
      if (fields.page) {
        delete next.focus
        if (!split) delete p.focus
      }
      p[key] = next
      return
    }
    if (split || p.view !== 'pdf:' + id) return
    const i = p.papers.findIndex((f) => f.id === id)
    if (i === -1) return
    p.papers = p.papers.slice()
    p.papers[i] = { ...p.papers[i], ...fields }
    if (fields.page) delete p.focus
  })

// Link changes replace their arrays, so isolating the note itself is enough.
// Keep potentially large version histories shared while typing a title.
function isolateNotes(p: Project, id: string, index?: NoteIndex) {
  p.notes = p.notes.map((n) => {
    if (n.id === id) return { ...n }
    if (!index) return n
    const links = index.parsed.get(n.id)?.links
    if (!n.wikiTargets && !n.ambiguousLinks && links?.length === 0) return n
    return { ...n }
  })
}

export const writeNoteTitle = (id: string, title: string, previous?: NoteIndex) =>
  local((p) => {
    const target = p.notes.find((n) => n.id === id)
    if (!target || (target.title ?? '') === title) return
    isolateNotes(p, id, previous)
    if (previous) anchorAll(p.notes, previous)
    const note = p.notes.find((n) => n.id === id)!
    if (title) note.title = title
    else delete note.title
    note.modified = Date.now()
    // A title edit doesn't invalidate the cursor or scroll position in the body.
    if (p.noteViews)
      p.noteViews = p.noteViews.map((v) =>
        v.id === id && v.modified === target.modified ? { ...v, modified: note.modified } : v,
      )
  })

export const writeNote = (
  id: string,
  text: string,
  index: NoteIndex,
  keep: boolean,
  binding?: { title: string; id: string },
  position?: PositionFields,
) =>
  local((p) => {
    const target = p.notes.find((n) => n.id === id)
    if (!target) return
    const rename = noteTitle(target) !== noteTitle({ ...target, text })
    isolateNotes(p, id, rename ? index : undefined)
    changeText(p, id, text, index, keep, binding)
    if (position) recordView(p, id, p.notes.find((n) => n.id === id)!.modified, position)
  })

type DraftEdit =
  | { title: string }
  | { blockId: string; offset: number; text?: string; end?: number; backward?: boolean }
function protectReview(p: Project, d: Draft, blockId?: string) {
  // refreshReviews can reopen a resolved comment in this same transaction.
  if (
    !p.submissions.some(
      (s) => s.draftId === d.id && s.comments.some((c) => c.resolved && (!blockId || c.blockId === blockId)),
    )
  )
    return
  if (p.review) p.review = { ...p.review }
  p.submissions = p.submissions.map((s) =>
    s.draftId !== d.id
      ? s
      : { ...s, comments: s.comments.map((c) => (!blockId || c.blockId === blockId ? { ...c } : c)) },
  )
}
export const writeTexPosition = (id: string, cursor: NonNullable<Draft['cursor']>) =>
  local((p) => {
    if (p.draftId !== id) return
    const at = p.drafts.findIndex((d) => d.id === id)
    const d = p.drafts[at]
    if (!d || (cursor.tex && !hasTexFile(d, cursor.tex.name))) return
    p.drafts = p.drafts.slice()
    p.drafts[at] = { ...d, cursor }
  })
export const writeTexFile = (
  id: string,
  name: string,
  expected: string,
  text: string,
  start: number,
  end: number,
  notify: (message: string) => void,
) =>
  local((p) => {
    if (p.draftId !== id || text === expected) return
    const at = p.drafts.findIndex((d) => d.id === id)
    if (at < 0) return
    const d = { ...p.drafts[at] }
    try {
      updateTexFile(d, name, text, expected)
    } catch (error) {
      notify(error instanceof Error ? error.message : '文件未修改')
      return
    }
    markTyping(d, 'file/' + name, start, end)
    d.cursor = texCursor(d, { name, offset: end })
    p.drafts = p.drafts.slice()
    p.drafts[at] = d
  })
export const writeSource = (
  id: string,
  view: SourceView,
  text: string,
  start: number,
  end: number,
  notify?: (message: string) => void,
) =>
  local((p) => {
    if (id !== p.draftId || text === view.text) return
    const at = p.drafts.findIndex((d) => d.id === id)
    if (at < 0) return
    const d = { ...p.drafts[at] }
    markTyping(d, 'source', start, end)
    if (!editSource(d, view, text)) {
      notify?.('请保留关联图片和引用，或切换到段落编辑调整来源。')
      return
    }
    d.cursor = texCursor(d, { name: mainFile(d), offset: end })
    protectReview(p, d)
    p.drafts = p.drafts.slice()
    p.drafts[at] = d
  })
export const writeDraft = (id: string, input: DraftEdit) =>
  local((p) => {
    if (p.draftId !== id) return
    const at = p.drafts.findIndex((d) => d.id === id)
    if (at < 0) return
    const d = { ...p.drafts[at] }
    if ('title' in input) {
      markTyping(d, 'title', 0, 0)
      renameSource(d, input.title)
    } else {
      const { blockId, offset } = input
      const i = d.blocks.findIndex((b) => b.id === blockId)
      if (i < 0) return
      if (input.text !== undefined) {
        markTyping(d, blockId, d.cursor?.blockId === blockId ? d.cursor.offset : 0, offset)
        d.blocks = d.blocks.slice()
        d.blocks[i] = { ...d.blocks[i], text: input.text }
        if (d.lastRewrite?.after.id === blockId) delete d.lastRewrite
        if (d.lastInsert?.id === blockId || d.lastInsert?.batch?.some((b) => b.id === blockId))
          delete d.lastInsert
        protectReview(p, d, blockId)
      }
      const range =
        input.text === undefined && input.end !== undefined && input.end > offset
          ? { end: input.end, backward: input.backward || undefined, selectionAt: d.modified ?? 0 }
          : {}
      d.cursor = { blockId, offset, ...range }
    }
    p.drafts = p.drafts.slice()
    p.drafts[at] = d
  })
