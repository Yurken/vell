import type { Note, NotePremise, Project, Source } from '../../shared/model'
import { saveVersion } from './history'

export const maxScope = 500
export const maxPremiseQuote = 20000

export function validScope(value: unknown) {
  return typeof value === 'string' && value.length <= maxScope && !value.includes('\0')
}

export function textExcerpt(s?: Source): s is Source {
  if (!s || s.rect || s.textRegion || !Number.isSafeInteger(s.page) || s.page < 1 || !s.quote.trim())
    return false
  const { start, end } = s
  if (start === undefined || end === undefined) return start === end
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end > start
}

// Equal words at distinct offsets can have different scopes, even on the same page.
export function sameExcerpt(a: Source, b: Source) {
  if (a.paperId !== b.paperId || a.page !== b.page) return false
  if (a.start !== undefined && b.start !== undefined) return a.start === b.start && a.end === b.end
  const plain = (s: string) => s.normalize('NFKC').replace(/\s+/gu, '')
  return plain(a.quote) === plain(b.quote)
}

export function premiseIssue(note: Pick<Note, 'source' | 'web' | 'premises'>, source: Source) {
  if (!textExcerpt(note.source) || note.web) return '请先将主张原文摘录为笔记。'
  if (!textExcerpt(source) || source.paperId !== note.source.paperId) return '请选择同一篇文献中的文字。'
  if (source.quote.length > maxPremiseQuote) return '选段过长，请缩短前提原文。'
  if (sameExcerpt(note.source, source)) return '主张原文不能同时作为自身的前提。'
  if (note.premises?.some((item) => sameExcerpt(item.source, source))) return '这段前提已关联。'
}

export type PremiseChange = {
  noteId: string
  action: 'add' | 'edit' | 'remove'
  expectedModified?: number
  source?: Source
  premiseNumber?: number
  scope?: string
}

export function changePremise(p: Project, input: PremiseChange) {
  const { noteId, action, source, expectedModified } = input
  const note = p.notes.find((n) => n.id === noteId)
  if (!note) throw Error('找不到指定的笔记。')
  if ((action !== 'add' || expectedModified !== undefined) && note.modified !== expectedModified)
    throw Error('请核对笔记的最新版本后再修改前提。')
  const scope = input.scope?.trim()
  if (input.scope !== undefined && !validScope(input.scope)) throw Error('适用范围无效或过长。')
  const next = [...(note.premises ?? [])]
  const number = input.premiseNumber ?? next.length + 1
  let selected: Source
  if (action === 'add') {
    if (!source || input.premiseNumber !== undefined) throw Error('请提供前提原文，不需指定序号。')
    const issue = premiseIssue(note, source)
    if (issue) throw Error(issue)
    if (!p.papers.some((f) => f.id === source.paperId)) throw Error('请先恢复原文。')
    const { paperId, page, quote, start, end } = source
    selected = { paperId, page, quote, ...(start !== undefined && { start, end }) }
    next.push({ source: selected, ...(scope && { scope }) })
  } else {
    const old = next[number - 1]
    if (source || !old || !Number.isSafeInteger(number)) throw Error('请按序号选择已有前提。')
    selected = old.source
    if (action === 'remove') {
      if (input.scope !== undefined) throw Error('解除关联时不能修改适用范围。')
      next.splice(number - 1, 1)
    } else {
      if (input.scope === undefined) throw Error('请填写适用范围，清空时传空字符串。')
      if ((old.scope ?? '') === scope) throw Error('适用范围未变化。')
      next[number - 1] = { source: selected, ...(scope && { scope }) }
    }
  }
  writePremises(p, note, next)
  return {
    noteId,
    modified: note.modified,
    premiseCount: next.length,
    premiseNumber: number,
    paperId: selected.paperId,
    page: selected.page,
    action,
  }
}

function writePremises(p: Project, note: Note, next: NotePremise[]) {
  saveVersion(note, '变更前的笔记', true)
  if (next.length) note.premises = next
  else delete note.premises
  const view = p.noteViews?.find((v) => v.id === note.id && v.modified === note.modified)
  note.modified = Math.max(Date.now(), note.modified + 1)
  if (view) view.modified = note.modified
}

// Inline undo only touches the links, never the note body or its other metadata.
export function undoPremiseChange(p: Project, before: Note, modified: number) {
  const note = p.notes.find((n) => n.id === before.id)
  if (!note || note.modified !== modified) throw Error('笔记已更新，请核对前提。')
  writePremises(p, note, structuredClone(before.premises ?? []))
}

export function premiseParts(premises: NotePremise[] = []) {
  return premises.map(({ source, scope }, i) => ({
    prefix: '前提 ' + (i + 1) + ' · 第 ' + source.page + ' 页 · ',
    text: source.quote,
    detail: scope && '适用范围（笔记） · ' + scope,
  }))
}

export function premiseText(premises?: NotePremise[]) {
  return premiseParts(premises)
    .map(({ prefix, text, detail }) => [prefix + text, detail].filter(Boolean).join('\n'))
    .join('\n')
}

export function premiseSources(note: Note) {
  return note.premises?.map(({ source }) => source)
}

export function noteContext({ text, source, premises }: Note) {
  if (!source || !premises?.length) return text
  return [
    text.trim() !== source.quote && text.trim(),
    '主张原文 · 第 ' + source.page + ' 页 · ' + source.quote,
    premiseText(premises),
  ]
    .filter(Boolean)
    .join('\n\n')
}
