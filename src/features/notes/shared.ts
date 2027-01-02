import type { Note, Paper, Project, EditProject, Prepare, Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { Insert } from '../writing/shared'
import { noteTitle } from './markdown'
import { keyOf, type NoteIndex } from './links'
import { noteContext, premiseSources, premiseText } from './premises'
export { noteTitle, previewBlocks } from './markdown'

export type NoteAction = (action: 'history' | 'map' | 'delete' | 'duplicate' | 'source', note: Note) => void

export interface NotesProps {
  project: Project
  edit: EditProject
  openSource: (source: Source) => void
  onInsert: (item: Insert) => void
  noteId?: string
  noteTarget?: Hit['noteMatch']
  consumedNoteTarget?: () => void
  setNoteId: (id: string | undefined) => void
  notify: (text: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
}

import { publicAddress, referenceText } from '../web/address'
export function searchNotes(notes: Note[], papers: Paper[], query: string, index?: NoteIndex) {
  if (index && query.startsWith('#') && index.tagCounts.has(keyOf(query.slice(1)))) {
    return notes.filter((n) => index.parsed.get(n.id)?.tags.has(keyOf(query.slice(1))))
  }
  const words = keyOf(query).split(/\s+/).filter(Boolean)
  if (!words.length) return notes
  const titles = new Map(papers.map((p) => [p.id, p.title]))
  return notes.filter((note) => {
    const source = note.source
    const text = keyOf(
      [
        note.title,
        note.fileName,
        note.text,
        note.web?.title,
        note.web?.url,
        note.web?.quote,
        source?.quote,
        premiseText(note.premises),
        source ? titles.get(source.paperId) : '',
      ].join('\n'),
    )
    return words.every((word) =>
      index && word.startsWith('#') && word.length > 1
        ? index.parsed.get(note.id)?.tags.has(word.slice(1))
        : text.includes(word),
    )
  })
}

function quoteBlock(text: string) {
  return text
    .trim()
    .split(/\r\n?|\n/)
    .map((line) => '> ' + line)
    .join('\n')
}

export function noteMarkdown(note: Note, papers: Paper[]) {
  const { source, text } = note
  if (note.web) {
    const quote = note.web.quote === text ? '' : '> ' + note.web.quote.replaceAll('\n', '\n> ')
    return [text, quote, '网页来源 · ' + referenceText(note.web)].filter(Boolean).join('\n\n')
  }
  if (!source) return text
  const paper = papers.find((p) => p.id === source.paperId)
  const citation = [
    paper?.title ?? '缺少文献',
    paper?.authors,
    paper?.year,
    paper?.doi,
    '第 ' + source.page + ' 页',
  ]
    .filter(Boolean)
    .join(' · ')
  const original = quoteBlock(source.quote)
  if (note.premises?.length) {
    const sections = note.premises.map(({ source: s, scope }, i) =>
      [
        '**前提 ' + (i + 1) + '** · 第 ' + s.page + ' 页',
        quoteBlock(s.quote),
        scope && '适用范围（笔记） · ' + scope,
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    const body = text.trim() && text.trim() !== source.quote ? [text, '---'] : []
    return [...body, '**主张原文** · ' + citation, original, ...sections].join('\n\n') + '\n'
  }
  const rect = !source.textRegion && source.rect
  const region = rect
    ? '框选区域（左、上、宽、高） · ' +
      [rect.x, rect.y, rect.w, rect.h].map((n) => (n * 100).toFixed(2) + '%').join('，')
    : ''
  return [text, '---', '来源　' + citation, region || original].join('\n\n') + '\n'
}

export function sharedNoteMarkdown(note: Note, papers: Paper[]) {
  const web = note.web && { ...note.web, url: publicAddress(note.web.url) }
  return noteMarkdown({ ...note, web }, papers)
}

export function noteMaterial(note: Note) {
  const text = noteContext(note).trim() || note.source?.quote
  const extraSources = premiseSources(note)
  return { text, source: note.source, web: note.web, ...(extraSources && { extraSources }) }
}

export function toAssistant(notes: Note[]) {
  const materials = notes.flatMap((note) => {
    const { text, ...links } = noteMaterial(note)
    if (!text) return []
    const title = noteTitle(note)
    const short = title.length > 48 ? title.slice(0, 48).replace(/[\uD800-\uDBFF]$/, '') + '…' : title
    return [{ label: '笔记 · ' + short, text, ...links }]
  })
  return {
    prompt:
      materials.length === 1
        ? '整理笔记中的结论和待核实的问题。'
        : '比较这些笔记的结论和证据，列出分歧与待核实的问题。',
    materials,
  }
}
