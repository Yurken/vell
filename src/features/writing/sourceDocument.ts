import { newBlock, type Block, type Draft, type TexDocument } from '../../shared/model'
import { texTokens } from './texTokens'

export type SourceBlock = Pick<Block, 'text' | 'section' | 'tex'>
type SourceParts = { tex: TexDocument; blocks: SourceBlock[]; title?: string }

// Tab labels and file names are plain text. Keep the complete argument, including
// its formatting commands, in the preamble.
function displayTitle(value?: string) {
  return value
    ?.replace(/\\(?:textcolor|color|zihao)\s*\{[^{}]*\}/g, '')
    .replace(
      /\\(?:text(?:bf|it|rm|sf|sc|sl|tt|normal|up)|bfseries|itshape|scshape|sffamily|rmfamily|ttfamily|normalfont|emph|underline|large|Large|LARGE|huge|Huge|small|tiny|normalsize|heiti|songti|kaiti)\b\s*/g,
      '',
    )
    .replace(/\\\\|[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Every character outside editable paragraph text belongs to one of the surrounding
// spans. Incomplete commands and comments must survive typing, save and undo too.
export function splitSource(source: string): SourceParts {
  const tokens = texTokens(source) ?? []
  const begin = tokens.find((t) => t.type === 'start')
  const finish = tokens.find((t) => t.type === 'end' && t.start >= (begin?.end ?? 0))
  const title = displayTitle(tokens.find((t) => t.type === 'documentTitle')?.value)
  const opening = tokens.find((t) => t.type === 'makeTitle' && t.start >= (begin?.end ?? 0))
  const end = finish?.start ?? source.length
  const start =
    opening && opening.end <= end && !source.slice(begin?.end, opening.start).trim()
      ? opening.end
      : (begin?.end ?? 0)
  let cursor = start
  const blocks: SourceBlock[] = []
  function add(from: number, to: number, section = false) {
    const text = source.slice(from, to)
    if (!text && !section) return
    blocks.push({ text, section, tex: { before: source.slice(cursor, from), after: section ? '}' : '' } })
    cursor = to + Number(section)
  }
  function paragraphs(to: number) {
    const data = source.slice(cursor, to)
    let at = cursor
    for (const chunk of data.split(/(\n[ \t]*\n+)/)) {
      const text = chunk.trim()
      const from = at + chunk.length - chunk.trimStart().length
      if (text) add(from, from + text.length)
      at += chunk.length
    }
  }
  for (const token of tokens) {
    if (token.type !== 'title' || token.start < cursor || token.end > end) continue
    paragraphs(token.start)
    add(token.end - 1 - token.value.length, token.end - 1, true)
  }
  paragraphs(end)
  if (!blocks.length) blocks.push({ text: '', tex: { before: '', after: '' } })
  return { title, blocks, tex: { head: source.slice(0, start), tail: source.slice(cursor) } }
}

export function sourceTitle(head: string) {
  return texTokens(head)?.find((t) => t.type === 'documentTitle')
}

export function renameSource(draft: Draft, title: string) {
  if (draft.tex) {
    const { head } = draft.tex
    const token = sourceTitle(head)
    if (token)
      draft.tex = {
        ...draft.tex,
        head: head.slice(0, token.end - 1 - token.value.length) + title + head.slice(token.end - 1),
      }
  }
  draft.title = draft.tex ? displayTitle(title) || title : title
}

export type DocumentSpan = {
  start: number
  end: number
  id: string
  text: string
  graphics: string
  citations: string
}
export type SourceView = {
  text: string
  spans: DocumentSpan[]
  head: string
  tail: string
  bibliography: string
}

// Keep project evidence separate from editable TeX. When an edit crosses a
// paragraph boundary, reattach managed figures and citations only at their
// original anchors. An imported command must never manufacture an attachment.
function reparse(draft: Draft, view: SourceView, next: string, from: number, to: number) {
  const delta = next.length - view.text.length
  const bib = view.bibliography
  const at = bib ? next.lastIndexOf(bib) : -1
  if (bib && at < 0) return
  const parts = splitSource(at < 0 ? next : next.slice(0, at) + next.slice(at + bib.length))
  const positions = new Map<number, Block>()
  for (const [i, s] of view.spans.entries()) {
    if (s.end <= from) positions.set(s.start, draft.blocks[i])
    else if (s.start >= to) positions.set(s.start + delta, draft.blocks[i])
  }
  const anchors = view.spans
    .map((span, i) => ({ span, block: draft.blocks[i], i }))
    .filter(
      ({ span, block }) =>
        span.graphics ||
        span.citations ||
        block.runId ||
        block.runIds?.length ||
        block.noteId ||
        block.annotation ||
        block.matrixCell,
    )
  const linkedBlocks = new Set(anchors.map((a) => a.block))
  let offset = parts.tex.head.length,
    anchor = 0
  const blocks = parts.blocks.map((b, index) => {
    offset += b.tex!.before.length
    const start = offset
    offset += b.text.length + b.tex!.after.length
    const linked = anchors[anchor]
    if (linked) {
      const { span, block, i } = linked
      const { graphics, citations } = span
      if (
        !b.section &&
        (!graphics || i === index) &&
        b.text.startsWith(graphics) &&
        b.text.endsWith(citations) &&
        (graphics || citations || b.text === span.text)
      ) {
        anchor++
        return { ...block, ...b, text: b.text.slice(graphics.length, b.text.length - citations.length) }
      }
    }
    const old = positions.get(start)
    const prior = old?.text === b.text && !linkedBlocks.has(old) ? old : undefined
    return { ...(prior ?? newBlock()), ...b }
  })
  if (anchor !== anchors.length || (bib && at !== next.length - bib.length - parts.tex.tail.length)) return
  return { ...parts, blocks }
}

// A local edit must not reassign evidence or figure anchors just because TeX is
// temporarily incomplete. Reparse at structural boundaries, including when the
// user finishes a section or types a complete document one character at a time.
export function editSource(draft: Draft, view: SourceView, next: string) {
  const prior = view.text
  if (next === prior) return true
  let from = 0,
    to = prior.length
  const delta = next.length - prior.length
  while (from < prior.length && from < next.length && prior[from] === next[from]) from++
  while (to > from && to + delta > from && prior[to - 1] === next[to + delta - 1]) to--
  const range = view.spans.findIndex((s) => s.start <= from && s.end >= to)
  const tail = prior.length - view.tail.length
  const changed = (lo: number, hi: number) => next.slice(lo, hi + delta)
  const inserted = next.slice(from, to + delta)
  const span = view.spans[range]
  const body = span && changed(span.start, span.end)
  const tailEnd = view.tail.indexOf('\\end{document}')
  const structural =
    /\\documentclass\b/.test(inserted) ||
    (tailEnd >= 0 && from >= tail && to <= tail + tailEnd && !!inserted.trim()) ||
    (inserted.includes('}') &&
      /\\(?:begin|end)\s*\{document\}$/.test(next.slice(Math.max(0, from - 24), to + delta))) ||
    (span &&
      !span.graphics &&
      !span.citations &&
      !draft.blocks[range].section &&
      (/\n[ \t]*\n/.test(body.trim()) ||
        (inserted.includes('}') && /\\(?:chapter|(?:sub){0,2}section)\*?\s*(?:\{|\[)/.test(body))))
  if (span && !structural) {
    const block = draft.blocks[range]
    draft.tex ??= { head: view.head, tail: view.tail }
    draft.blocks = draft.blocks.slice()
    draft.blocks[range] = { ...block, text: body }
  } else if (!structural && to <= view.head.length) {
    const head = changed(0, view.head.length)
    draft.tex = { head, tail: view.tail }
    const title = displayTitle(sourceTitle(head)?.value)
    if (title) draft.title = title
  } else if (!structural && from >= tail && prior.length) {
    draft.tex = { head: view.head, tail: changed(tail, prior.length) }
  } else {
    const parts = reparse(draft, view, next, from, to)
    if (!parts) return false
    draft.blocks = parts.blocks
    delete draft.cursor
    draft.tex = parts.tex
    if (parts.title) draft.title = parts.title
  }
  delete draft.lastInsert
  delete draft.lastRewrite
  return true
}
