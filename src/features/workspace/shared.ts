import {
  currentDraft,
  paperTab,
  uid,
  type Project,
  type Tab,
  type Source,
  type Paper,
  type Note,
} from '../../shared/model'

export type Location = { tab: Tab; focus?: Source; returnTo?: Tab; page?: number; scroll?: number }
export function currentLocation(project: Project): Location {
  const paper = project.papers.find((p) => paperTab(p.id) === project.view)
  return {
    tab: project.view,
    focus: project.focus,
    returnTo: project.returnTo,
    page: paper?.page,
    scroll: paper?.scroll,
  }
}
export function navigate(p: Project, dest: Location) {
  const { tab, focus, returnTo, page, scroll } = dest
  if (tab.startsWith('pdf:')) {
    const paper = p.papers.find((item) => paperTab(item.id) === tab)
    if (!paper) return
    if (focus?.paperId === paper.id) {
      paper.page = focus.page
      paper.scroll = 0
    } else if (page) {
      paper.page = page
      paper.scroll = scroll ?? 0
    }
  }
  p.focus = focus
  p.returnTo = returnTo
  p.view = tab
  if (!p.tabs.includes(tab)) p.tabs.push(tab)
}
const labels = {
  home: '项目概览',
  papers: '文献库',
  notes: '笔记',
  write: '写作',
  experiments: '实验',
  submission: '投稿',
  matrix: '文献对比',
}
export const tabs = Object.keys(labels) as (keyof typeof labels)[]
export function label(p: Project, tab: Tab): string {
  if (tab === 'write') return currentDraft(p).title
  if (tab.startsWith('pdf:')) return p.papers.find((f) => paperTab(f.id) === tab)?.title ?? '文献'
  return labels[tab as keyof typeof labels]
}
export function createPaper(id: string, name: string, size: number): Paper {
  return {
    id,
    title: name.replace(/\.pdf$/i, '') || name,
    fileName: name,
    size,
    page: 1,
    zoom: 100,
    scroll: 0,
    authors: '',
    year: '',
    doi: '',
    tags: '',
    method: '',
    dataset: '',
    result: '',
    added: Date.now(),
  }
}
export const newNote = (text: string, source?: Source): Note => ({
  id: uid(),
  text,
  source,
  modified: Date.now(),
})

export type Hit = {
  title: string
  category: string
  tab: Tab
  source?: Source
  draftId?: string
  noteId?: string
  runId?: string
  review?: Project['review']
  passage?: { blockId: string; offset: number; length: number }
}
export function find(p: Project, query: string): Hit[] {
  const q = query.trim().toLocaleLowerCase()
  const includes = (s: string) => s.toLocaleLowerCase().includes(q)
  const hits: Hit[] = []
  for (const paper of p.papers) {
    if (includes([paper.title, paper.fileName, paper.authors, paper.doi, paper.tags, paper.year].join(' ')))
      hits.push({ title: paper.title, tab: paperTab(paper.id), category: '文献' })
  }
  for (const n of p.notes) {
    if (includes(n.text + ' ' + (n.source?.quote ?? '')))
      hits.push({
        title: n.text || n.source?.quote || '空白笔记',
        tab: 'notes',
        category: '笔记',
        noteId: n.id,
      })
  }
  for (const d of p.drafts) {
    if (includes(d.title)) hits.push({ title: d.title, category: '文稿', tab: 'write', draftId: d.id })
    if (q)
      for (const b of d.blocks) {
        const offset = b.text.toLocaleLowerCase().indexOf(q)
        if (offset < 0) continue
        const title =
          (offset > 18 ? '…' : '') + b.text.slice(Math.max(0, offset - 18), offset + q.length + 50)
        hits.push({
          title,
          category: d.title,
          tab: 'write',
          draftId: d.id,
          passage: { blockId: b.id, offset, length: q.length },
        })
      }
  }
  for (const r of p.runs)
    if (includes(r.name + ' ' + r.config + ' ' + r.result))
      hits.push({ title: r.name, category: '实验', tab: 'experiments', runId: r.id })
  for (const entry of p.submissions) {
    if (includes(entry.venue))
      hits.push({
        title: entry.venue,
        category: '投稿',
        tab: 'submission',
        review: { submissionId: entry.id },
      })
    if (q)
      for (const c of entry.comments) {
        const text = [c.text, c.reply].find(includes)
        if (text)
          hits.push({
            title: text,
            category: entry.venue + ' · ' + (text === c.text ? '审稿意见' : '回复'),
            tab: 'submission',
            review: { submissionId: entry.id, commentId: c.id },
          })
      }
  }
  for (const tab of tabs) if (includes(labels[tab])) hits.push({ title: labels[tab], category: '前往', tab })
  return hits
}
