import { uid, type Note, type Paper, type Project, type Source, type StudyRecord } from '../../shared/model'
import { frontMatter } from '../notes/markdown'
import { anchorKey, markKey } from '../reader/annotations'
import { paperStudies } from '../reader/studyRecords'
import { addPaper, hasProgress, localPaper } from './globalPapers'
import { bringNotes, noteIds, type TransferredNote } from './transferNotes'

type Mark = NonNullable<Paper['annotations']>[number]
type Progress = Pick<Paper, 'page' | 'scroll' | 'zoom' | 'spread'>
type Payload =
  | { kind: 'progress'; value: Progress }
  | { kind: 'annotations'; value: Omit<Mark, 'id'> }
  | { kind: 'studies'; value: Omit<StudyRecord, 'id' | 'model'> }
  | { kind: 'notes'; value: TransferredNote }
export type ReadingItem = Payload & { key: string; source: Source; skip?: string }
export type ReadingPreview = {
  targetId: string
  origin: Project
  paperId: string
  ids: Map<string, string>
  items: ReadingItem[]
}

export type ReadingReceipt = {
  count: number
  added: boolean
  restored: boolean
}
const page = (n: number) => Number.isSafeInteger(n) && n > 0
function copyFigure(figure: StudyRecord['figure']) {
  if (!figure) return
  const { data, origin, rect } = figure
  const { x, y, w, h } = rect
  return { data, origin, rect: { x, y, w, h } }
}
const studyKey = (s: Omit<StudyRecord, 'id' | 'model'>) =>
  JSON.stringify([s.task, s.language ?? '', s.start, s.count, s.text.trim(), copyFigure(s.figure)])
const noteKey = (s: Source, text: string, title = '', premises?: Note['premises']) =>
  JSON.stringify([anchorKey(s), text.trim(), title.trim(), premises?.map((r) => [anchorKey(r.source), r.scope])])
const noteKeys = (notes: Note[], id: string) =>
  new Set(
    notes
      .filter((n) => n.source?.paperId === id)
      .map((n) => noteKey(n.source!, frontMatter(n.text).body, n.title, n.premises)),
  )

// Only copy fields known to be part of a PDF selection. Workspace backups may
// contain extensions, so cloning a complete source object is not appropriate.
function clean(s: Source): Source {
  const { paperId, page, quote, start, end, rect, textRegion } = s
  return {
    paperId,
    page,
    quote,
    ...(start !== undefined && { start }),
    ...(end !== undefined && { end }),
    ...(textRegion && { textRegion }),
    ...(rect && { rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h } }),
  }
}
function itemsFor(p: Project, origin: Project, f: Paper, ids: Map<string, string>): ReadingItem[] {
  const local = localPaper(p, f.id)
  const items: ReadingItem[] = []
  const { page: n, scroll, zoom, spread } = f
  if (
    hasProgress(f) &&
    page(n) &&
    Number.isFinite(scroll) &&
    scroll >= 0 &&
    scroll <= 1 &&
    zoom >= 50 &&
    zoom <= 300
  ) {
    items.push({
      kind: 'progress',
      key: 'progress',
      source: { paperId: f.id, page: n, quote: '' },
      value: { page: n, scroll, zoom, spread: !!spread },
      skip: local && hasProgress(local) ? '保留当前进度' : undefined,
    })
  }
  const marks = new Set(local?.annotations?.map((a) => markKey(a.source)))
  for (const a of f.annotations ?? []) {
    if (a.source.paperId !== f.id || !page(a.source.page)) continue
    const source = clean(a.source)
    const key = markKey(source)
    items.push({
      kind: 'annotations',
      key: 'a:' + a.id,
      source,
      value: { source, note: a.note, kind: a.kind, color: a.color },
      skip: marks.has(key) ? '此处已有标注' : undefined,
    })
    marks.add(key)
  }
  const studies = new Set(local?.studies?.map(studyKey))
  for (const r of paperStudies(f.studies, f.id)) {
    const { task, language, start, count, paperId, created, text } = r
    const figure = copyFigure(r.figure)
    const value = {
      task,
      ...(task === '翻译' && language && { language }),
      ...(figure && { figure }),
      start,
      count,
      paperId,
      created,
      text,
    }
    const key = studyKey(value)
    items.push({
      kind: 'studies',
      key: 's:' + r.id,
      value,
      source: { paperId, page: start, quote: '', ...(figure && { rect: figure.rect }) },
      skip: studies.has(key) ? '已有研读记录' : undefined,
    })
    studies.add(key)
  }
  const removed = (p.deletedNotes ?? []).map((r) => r.note)
  const deletedKeys = noteKeys(removed, f.id)
  const deletedIds = new Set(removed.map((n) => n.id))
  const noteSet = noteKeys(p.notes, f.id)
  const localIds = new Set(p.notes.map((n) => n.id))
  for (const n of origin.notes) {
    if (n.source?.paperId !== f.id || !page(n.source.page)) continue
    const text = frontMatter(n.text).body
    const title = n.title?.trim() ? n.title : undefined
    const id = ids.get(n.id)
    if (!id || (!text.trim() && !title)) continue
    const source = clean(n.source)
    const premises = n.premises?.map(({ source, scope }) => ({ source: clean(source), ...(scope && { scope }) }))
    if (premises?.some((item) => item.source.paperId !== f.id)) continue
    const key = noteKey(source, text, title, premises)
    items.push({
      kind: 'notes',
      key: 'n:' + n.id,
      source,
      value: { id, title, text, source, originalId: n.id, ...(premises && { premises }) },
      skip:
        localIds.has(id) || noteSet.has(key)
          ? '已有笔记'
          : deletedIds.has(id) || deletedKeys.has(key)
            ? '在已删除笔记中'
            : undefined,
    })
    localIds.add(id)
    noteSet.add(key)
  }
  return items
}

function checkedPaper(p: Project, origin: Project, id: string) {
  const f = origin.papers.find((f) => f.id === id)
  const current = localPaper(p, id)
  if (!f || origin.id === p.id || !/^[a-f0-9]{64}$/.test(id) || (current && current.size !== f.size)) return
  return f
}

export async function previewReading(
  target: Project,
  origin: Project,
  paperId: string,
): Promise<ReadingPreview> {
  const f = checkedPaper(target, origin, paperId)
  if (!f) throw Error('来源项目或 PDF 不一致，请重新选择')
  const ids = await noteIds(target.id, origin, paperId)
  return { targetId: target.id, origin, paperId, ids, items: itemsFor(target, origin, f, ids) }
}

// Rebuild the allow-list at confirmation. All checks precede restore/add so a
// rejected or empty selection cannot add a paper or revive an archived copy.
export function bringReading(
  target: Project,
  origin: Project,
  preview: ReadingPreview,
  selected: Set<string>,
): ReadingReceipt | string {
  const stale = '记录已变化，请重新选择'
  const { targetId, paperId, ids } = preview
  const f = checkedPaper(target, origin, paperId)
  if (!f || target.id !== targetId || origin !== preview.origin || !selected.size) return stale
  const chosen = (items: ReadingItem[]) => items.filter((r) => selected.has(r.key) && !r.skip)
  const items = chosen(itemsFor(target, origin, f, ids))
  if (items.length !== selected.size || JSON.stringify(items) !== JSON.stringify(chosen(preview.items)))
    return stale
  const added = !localPaper(target, paperId)
  const restored = !added && !target.papers.some((t) => t.id === paperId)
  const paper = addPaper(target, f)
  if (added) paper.tags = ''
  const notes: TransferredNote[] = []
  const selectedMarks = new Map<string, string>()
  for (const item of items) {
    switch (item.kind) {
      case 'progress':
        Object.assign(paper, item.value)
        break
      case 'annotations': {
        const id = uid()
        selectedMarks.set(item.key.slice(2), id)
        ;(paper.annotations ??= []).push({ id, ...item.value })
        break
      }
      case 'studies':
        ;(paper.studies ??= []).push({ id: uid(), ...item.value })
        break
      case 'notes':
        notes.push(item.value)
    }
  }
  bringNotes(target, origin, notes, selectedMarks)
  return { count: items.length, added, restored }
}
