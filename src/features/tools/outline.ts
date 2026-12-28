import { citedPages, type Draft, type Project, type Block, type Source } from '../../shared/model'
import { references } from '../writing/shared'
import { webDescription } from '../web/address'

type Page = { heading: string; lines: string[]; refs: string[]; figure?: Source }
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
  const pages: Page[] = []
  let heading = d.title
  let headingRefs = new Map<string, string>()
  let refs = new Map<string, string>()
  for (const b of d.blocks) {
    if (!b.text.trim()) continue
    if (b.section) {
      heading = b.text
      headingRefs = labels(b)
      continue
    }
    const listed = labels(b)
    const chars = Array.from(b.text)
    for (let i = 0; i < chars.length; i += 160) {
      const line = chars.slice(i, i + 160).join('')
      let last = pages.at(-1)
      if (
        !last ||
        last.figure ||
        b.figure ||
        last.heading !== heading ||
        last.lines.length >= 3 ||
        last.lines.join('').length + line.length > 205
      ) {
        last = { heading, lines: [], refs: [], figure: b.figure && i === 0 ? b.source : undefined }
        pages.push(last)
        refs = new Map(headingRefs)
      }
      last.lines.push(line)
      for (const [key, label] of listed) refs.set(key, label)
      last.refs = [...refs.values()]
    }
  }
  return pages
}
