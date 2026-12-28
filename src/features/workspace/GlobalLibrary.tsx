import { restorePaper } from '../library/removal'
import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import {
  currentProject,
  paperTab,
  type Paper,
  type Workspace,
  type Go,
  type EditProject,
} from '../../shared/model'
export function sharedLibrary(w: Workspace) {
  const papers = new Map<string, { paper: Paper; projects: string[] }>()
  for (const p of w.projects)
    for (const paper of p.papers) {
      const existing = papers.get(paper.id)
      if (existing) existing.projects.push(p.name)
      else papers.set(paper.id, { paper, projects: [p.name] })
    }
  for (const row of currentProject(w).removedPapers ?? []) {
    if (!papers.has(row.paper.id))
      papers.set(row.paper.id, { paper: row.paper, projects: ['已从当前项目移除'] })
  }
  return [...papers.values()]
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
export function GlobalLibrary({
  workspace,
  edit,
  go,
  onClose,
}: {
  workspace: Workspace
  edit: EditProject
  go: Go
  onClose: () => void
}) {
  const [q, set] = useState('')
  const p = currentProject(workspace)
  const results = sharedLibrary(workspace).filter(({ paper: f, projects }) =>
    [f.title, f.authors, f.doi, f.bibKey, f.venue, f.tags, ...projects]
      .join(' ')
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  )
  const current = new Set(p.papers.map((f) => f.id))
  function add(f: Paper) {
    if (!current.has(f.id))
      edit((x) => {
        if (!restorePaper(x, f.id)) {
          x.papers.unshift(sharePaper(f))
          x.filter = ''
          x.libraryFilter = 'all'
          delete x.libraryTopic
        }
      })
    onClose()
    go(paperTab(f.id))
  }
  return (
    <Dialog title="全部项目的文献" onClose={onClose}>
      <input
        data-focus
        className="field"
        aria-label="搜索全部文献"
        placeholder="题名、作者、项目或 DOI"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      <div className="scroller results">
        {results.map(({ paper: f, projects }) => (
          <div className="list-row" key={f.id}>
            <div className="fill">
              <div className="cut" title={f.title}>
                {f.title}
              </div>
              <div className="quiet cut">{projects.join(' · ')}</div>
            </div>
            <button className="btn" onClick={() => add(f)}>
              {current.has(f.id)
                ? '打开'
                : p.removedPapers?.some((row) => row.paper.id === f.id)
                  ? '恢复到当前项目'
                  : '加入当前项目'}
            </button>
          </div>
        ))}
        {!results.length && <p className="muted">未找到文献</p>}
      </div>
    </Dialog>
  )
}
