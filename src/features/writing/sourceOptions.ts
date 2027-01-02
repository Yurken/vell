import type { Project, Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { noteTitle } from '../notes/markdown'

export type Option = { source: Source; title: string; clip: string; kind: string; key: string; query: string }
export function sourceOptions(p: Project) {
  const papers = new Map(p.papers.map((f) => [f.id, f]))
  const rows = new Map<string, Option>()
  function add(source: Source | undefined, kind: string, context = '') {
    if (!source) return
    const paper = papers.get(source.paperId)
    if (!paper) return
    const key = anchorKey(source)
    if (rows.has(key)) return
    const title = paper.title + ' · 第 ' + source.page + ' 页'
    const clip = source.quote || context || (source.textRegion ? '文字标注' : source.rect ? '图表选区' : '')
    const query = [title, context, clip, paper.authors, paper.year, paper.doi, paper.bibKey, kind]
      .join(' ')
      .toLocaleLowerCase()
    rows.set(key, { source, title, clip, kind, key, query })
  }
  if (p.split) add(p.split.focus ?? { paperId: p.split.paperId, page: p.split.page, quote: '' }, '分屏')
  for (const n of p.notes) {
    add(n.source, '笔记', noteTitle(n))
    for (const { source, scope } of n.premises ?? [])
      add(source, '笔记前提', [noteTitle(n), scope].filter(Boolean).join(' · '))
  }
  for (const f of p.papers) {
    for (const a of f.annotations ?? []) add(a.source, '标注', a.note)
    for (const source of Object.values(f.evidence ?? {})) add(source, '对比')
  }
  for (const r of p.runs) add(r.source, '实验', r.name)
  for (const plan of p.plans ?? [])
    for (const entry of plan.versions[0]?.sources ?? []) add(entry.source, '研究计划', plan.versions[0].text)
  for (const f of p.papers) add({ paperId: f.id, page: f.page, quote: '' }, '阅读位置')
  return [...rows.values()]
}
