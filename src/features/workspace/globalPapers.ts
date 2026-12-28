import { currentProject, type Project, type Paper, type Workspace } from '../../shared/model'
import { restorePaper } from '../library/removal'

export type PaperCopy = { project: Project; paper: Paper; removed?: boolean }
export type SharedPaper = { paper: Paper; projects: string[]; matches: PaperCopy[] }
const fold = (s: string) => s.trim().normalize('NFKC').toLowerCase()
export function projectNames(projects: Project[]) {
  const counts = new Map<string, number>()
  const names = new Map<string, string>()
  for (const { name } of projects) counts.set(name, (counts.get(name) ?? 0) + 1)
  const serial = new Map<string, number>()
  for (const { name, id } of projects) {
    const n = (serial.get(name) ?? 0) + 1
    serial.set(name, n)
    names.set(id, counts.get(name) === 1 ? name : name + '（' + n + '）')
  }
  return names
}
function includes({ paper: f, project }: PaperCopy, q: string) {
  return (
    !q ||
    fold(
      [f.title, f.authors, f.fileName, f.doi, f.bibKey, f.venue, f.year, f.tags, project.name].join(' '),
    ).includes(q)
  )
}

// One row per file, but retain each project's own bibliography. A matching
// author or title should never surface a different project's metadata.
export function sharedLibrary(w: Workspace, query = ''): SharedPaper[] {
  const current = currentProject(w)
  const all = new Map<string, PaperCopy[]>()
  function add(copy: PaperCopy) {
    const list = all.get(copy.paper.id)
    if (list) list.push(copy)
    else all.set(copy.paper.id, [copy])
  }
  for (const project of w.projects) for (const paper of project.papers) add({ project, paper })
  for (const { paper } of current.removedPapers ?? []) add({ project: current, paper, removed: true })
  const result: SharedPaper[] = []
  const q = fold(query)
  for (const copies of all.values()) {
    const matches = copies.filter((c) => includes(c, q))
    const best = matches.find((c) => c.project.id === current.id) ?? matches[0]
    if (best) result.push({ paper: best.paper, projects: matches.map((c) => c.project.name), matches })
  }
  return result
}

export function sharePaper(f: Paper): Paper {
  const { id, title, authors, year, doi, size, fileName, abstract, tags } = f
  return {
    id,
    title,
    bibKey: f.bibKey,
    venue: f.venue,
    authors,
    year,
    doi,
    size,
    fileName,
    abstract,
    tags,
    page: 1,
    scroll: 0,
    zoom: 100,
    method: '',
    dataset: '',
    result: '',
    added: Date.now(),
  }
}

export function addPaper(p: Project, f: Paper) {
  const active = restorePaper(p, f.id)
  if (active) return active
  const copy = sharePaper(f)
  p.papers.unshift(copy)
  p.filter = ''
  p.libraryFilter = 'all'
  delete p.libraryTopic
  return copy
}
export function localPaper(p: Project, id: string) {
  return p.papers.find((f) => f.id === id) ?? p.removedPapers?.find((r) => r.paper.id === id)?.paper
}

export function hasProgress(f: Paper) {
  return f.page !== 1 || f.zoom !== 100 || f.scroll > 0 || !!f.spread
}

export function readingCopies(w: Workspace) {
  const result = new Map<string, PaperCopy[]>()
  for (const project of w.projects) {
    if (project.id === w.active) continue
    const notes = new Set(project.notes.map((n) => n.source?.paperId))
    for (const paper of project.papers) {
      if (!hasProgress(paper) && !paper.annotations?.length && !paper.studies?.length && !notes.has(paper.id))
        continue
      const record = { paper, project }
      const list = result.get(paper.id)
      if (list) list.push(record)
      else result.set(paper.id, [record])
    }
  }
  return result
}
