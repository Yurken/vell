import { citedPages, type Draft, type Project, type Block, type Source } from '../../shared/model'
import { references } from '../writing/shared'
import { webDescription } from '../web/address'

export type SlidePassage = { index: number; blockId: string; offset: number; length: number }
export type SlidePage = {
  heading: string
  headingIndex?: number
  lines: string[]
  refs: string[]
  figure?: Source
  figureIndex?: number
  passages: SlidePassage[]
}
export function outline(p: Project, d: Draft) {
  const papers = new Map(references(p, d).map((ref) => [ref.id, ref]))
  const runs = new Map(p.runs.map((r) => [r.id, r.name]))
  for (const r of d.frozenRuns ?? []) runs.set(r.id, r.name)
  function labels(b: Block) {
    const refs = new Map<string, string>()
    if (b.web) refs.set('web:' + b.web.id, webDescription(papers.get(b.web.id) ?? b.web))
    for (const { paperId, page } of citedPages(b)) {
      const title = papers.get(paperId)?.title || '原文'
      refs.set('pdf:' + paperId + ':' + page, title + ' · 第 ' + page + ' 页')
    }
    for (const id of [...(b.runId ? [b.runId] : []), ...(b.runIds ?? [])]) {
      const name = runs.get(id)
      if (name) refs.set('run:' + id, '实验 · ' + name)
    }
    return refs
  }
  const pages: SlidePage[] = []
  let heading = d.title
  let headingIndex: number | undefined
  let headingRefs = new Map<string, string>()
  let refs = new Map<string, string>()
  for (const [index, b] of d.blocks.entries()) {
    if (!b.text.trim() && !b.figure) continue
    if (b.section) {
      heading = b.text
      headingIndex = index
      headingRefs = labels(b)
      continue
    }
    const listed = labels(b)
    const chars = Array.from(b.text)
    let offset = 0
    for (let i = 0; i < Math.max(1, chars.length); i += 160) {
      const line = chars.slice(i, i + 160).join('')
      let last = pages.at(-1)
      if (
        !last ||
        last.figureIndex !== undefined ||
        b.figure ||
        last.headingIndex !== headingIndex ||
        last.lines.length >= 3 ||
        last.lines.join('').length + line.length > 205
      ) {
        last = { heading, headingIndex, lines: [], refs: [], passages: [] }
        if (b.figure && i === 0) {
          last.figureIndex = index
          if (!b.image) last.figure = b.source
        }
        pages.push(last)
        refs = new Map(headingRefs)
      }
      last.lines.push(line)
      // Keep the editor's UTF-16 offsets even though wrapping counts Unicode
      // code points. One paragraph can cross pages or occupy two lines here.
      const passage = last.passages.at(-1)
      if (passage?.index === index) passage.length += line.length
      else last.passages.push({ index, blockId: b.id, offset, length: line.length })
      offset += line.length
      for (const [key, label] of listed) refs.set(key, label)
      last.refs = [...refs.values()]
    }
  }
  return pages
}
