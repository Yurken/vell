import { paperTab, type AnnotationLink, type Project, type Source } from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import { anchorKey, areaRect } from '../reader/annotations'
import { annotationText } from '../reader/captions'
import type { PdfAnnotation } from '../reader/shared'
import { annotationKey } from '../search/annotationSearch'
import { annotationSections, sections } from '../search/sections'
import type { Hit } from '../workspace/find'

type Target = { source?: Source; annotation?: AnnotationLink }
export type AnnotationTrace = {
  status: 'same' | 'changed' | 'missing' | 'moved' | 'partial'
  text?: string
  source?: Source
}
export type AnnotationUse = {
  noteId?: string
  draftId?: string
  blockId?: string
  title: string
  index: number
  status: AnnotationTrace['status']
}

function present(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function validSource(source: Source | undefined): source is Source {
  if (
    !source ||
    !present(source.paperId) ||
    typeof source.quote !== 'string' ||
    !Number.isSafeInteger(source.page) ||
    source.page < 1
  )
    return false
  const { rect, start, end } = source
  if (rect !== undefined && (!rect || !areaRect(rect, 1, 1))) return false
  return (
    (start === undefined && end === undefined) ||
    (start !== undefined &&
      end !== undefined &&
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end > start)
  )
}

function uniqueMark(project: Project, paperId: string, id: string) {
  if (!present(paperId) || !present(id)) return
  const papers = project.papers.filter((p) => p.id === paperId)
  if (papers.length !== 1) return
  const marks = papers[0].annotations?.filter((m) => m.id === id)
  if (marks?.length !== 1) return
  const mark = marks[0]
  if (validSource(mark.source) && mark.source.paperId === paperId && typeof mark.note === 'string')
    return mark
}

function segments(text: string) {
  return new Map(sections(text).map(({ start, end }) => [start, end]))
}

// Search offsets address the selected annotation field. They are never PDF text-layer offsets.
export function linkForHit(hit: Hit, text: string, passageId: string): AnnotationLink | undefined {
  const { source, annotationId: id, annotationField: field } = hit
  if (
    !validSource(source) ||
    hit.tab !== paperTab(source.paperId) ||
    !present(id) ||
    (field !== 'note' && field !== 'quote') ||
    !present(text) ||
    !present(passageId)
  )
    return
  const paperId = source.paperId
  const key = annotationKey(paperId, id, field)
  const link = { paperId, id, field, text }
  if (passageId === key) {
    if (field === 'quote' && text !== source.quote) return
    return link
  }
  if (!passageId.startsWith(key + ':')) return
  const suffix = passageId.slice(key.length + 1)
  const start = Number(suffix)
  if (!Number.isSafeInteger(start) || start < 0 || String(start) !== suffix || hit.title !== text) return
  if (
    field === 'quote' &&
    (segments(source.quote).get(start) !== start + text.length || !source.quote.startsWith(text, start))
  )
    return
  return { ...link, start }
}

export function compareMark(mark: PdfAnnotation | undefined) {
  // An annotation can be used by many paragraphs. Split a long field only once per check.
  const parts = new Map<AnnotationLink['field'], Map<number, number>>()
  const fixed = new Map<AnnotationLink['field'], Map<number, number>>()
  const anchor = mark && anchorKey(mark.source)
  return ({ source: original, annotation: link }: Target): AnnotationTrace => {
    if (
      !mark ||
      !validSource(mark.source) ||
      typeof mark.note !== 'string' ||
      !link ||
      mark.id !== link.id ||
      mark.source.paperId !== link.paperId ||
      typeof link.text !== 'string' ||
      !validSource(original) ||
      original.paperId !== link.paperId
    )
      return { status: 'missing' }
    const source = mark.source
    if (anchorKey(original) !== anchor || !!original.textRegion !== !!source.textRegion)
      return { status: 'moved', source }
    let text: string
    switch (link.field) {
      case 'note':
        text = mark.note
        break
      case 'quote':
        text = source.quote
        break
      case 'excerpt':
        text = annotationText(mark)
        break
      default:
        return { status: 'missing' }
    }
    if (link.start !== undefined) {
      const start = link.start
      if (
        link.field === 'excerpt' ||
        !link.text.trim() ||
        !Number.isSafeInteger(start) ||
        start < 0 ||
        !text.startsWith(link.text, start)
      )
        return { status: 'partial' }
      let bounds = parts.get(link.field)
      if (!bounds) {
        bounds = segments(text)
        parts.set(link.field, bounds)
      }
      // A saved selection can end on the fixed annotation boundary even if
      // search now keeps an identifier intact. Never accept arbitrary substrings.
      const end = start + link.text.length
      if (bounds.get(start) !== end) {
        let ranges = fixed.get(link.field)
        if (!ranges) {
          ranges = new Map(Array.from(annotationSections(text), (row) => [row.start, row.end] as const))
          fixed.set(link.field, ranges)
        }
        if (ranges.get(start) !== end) return { status: 'partial' }
      }
      return { status: 'same', text: link.text, source }
    }
    if (!text.trim()) {
      if (source.rect && !source.quote.trim() && !link.text.trim() && link.field !== 'quote')
        return { status: 'same', text: '', source }
      return { status: 'missing' }
    }
    return { status: text === link.text ? 'same' : 'changed', text, source }
  }
}

export function traceAnnotation(project: Project, target: Target): AnnotationTrace | undefined {
  const link = target.annotation
  if (!link) return
  return compareMark(uniqueMark(project, link.paperId, link.id))(target)
}

export function annotationUses(project: Project, paperId: string, id: string): AnnotationUse[] {
  const mark = uniqueMark(project, paperId, id)
  if (!mark) return []
  const matches = ({ source, annotation }: Target) =>
    annotation?.paperId === paperId && annotation.id === id && source?.paperId === paperId
  const check = compareMark(mark)
  const uses: AnnotationUse[] = []
  for (const [index, note] of project.notes.entries()) {
    if (matches(note))
      uses.push({ noteId: note.id, title: noteTitle(note), index, status: check(note).status })
  }
  for (const draft of project.drafts) {
    for (const [index, block] of draft.blocks.entries()) {
      if (!block.section && matches(block))
        uses.push({
          draftId: draft.id,
          blockId: block.id,
          title: draft.title,
          index,
          status: check(block).status,
        })
    }
  }
  return uses
}
