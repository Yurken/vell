import { useMemo, useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import {
  currentProject,
  paperTab,
  type Paper,
  type Workspace,
  type Go,
  type EditProject,
} from '../../shared/model'
import { addPaper, readingCopies, sharedLibrary, projectNames, type PaperCopy } from './globalPapers'
import { ReadingTransferDialog } from './ReadingTransferDialog'
import './globalLibrary.css'

export { sharedLibrary, sharePaper } from './globalPapers'

function Bibliography({ copies, names }: { copies: PaperCopy[]; names: Map<string, string> }) {
  const byTitle = new Map<string, { paper: Paper; names: string[] }>()
  for (const { project, paper, removed } of copies) {
    const key = JSON.stringify([paper.title, paper.authors, paper.year])
    const name = (names.get(project.id) ?? project.name) + (removed ? '（已移除）' : '')
    const group = byTitle.get(key)
    if (group) group.names.push(name)
    else byTitle.set(key, { paper, names: [name] })
  }
  return (
    <div className="fill gl-meta">
      {Array.from(byTitle, ([key, { paper, names }]) => {
        const authors = [paper.authors, paper.year].filter(Boolean).join(' · ')
        const projects = names.join('、')
        return (
          <div key={key}>
            <div className="cut" title={paper.title}>
              {paper.title}
            </div>
            <div className="muted gl-attribution" title={[authors, projects].filter(Boolean).join(' · ')}>
              {authors && (
                <>
                  <span className="cut">{authors}</span> ·{' '}
                </>
              )}
              <span className="cut">{projects}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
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
  const [selected, choose] = useState<{ targetId: string; paperId: string; originId: string }>()
  const p = currentProject(workspace)
  const results = useMemo(() => sharedLibrary(workspace, q), [workspace, q])
  const copies = useMemo(() => readingCopies(workspace), [workspace])
  const names = useMemo(() => projectNames(workspace.projects), [workspace.projects])
  const current = new Set(p.papers.map((f) => f.id))
  const removed = new Set(p.removedPapers?.map((row) => row.paper.id))
  function add(f: Paper) {
    if (!current.has(f.id))
      edit((x) => {
        addPaper(x, f)
      })
    onClose()
    go(paperTab(f.id))
  }
  return (
    <>
      <TaskPanel placement="wide" title="全部项目的文献" onClose={onClose}>
        <input
          data-focus
          className="field"
          aria-label="搜索全部文献"
          placeholder="题名、作者、项目或 DOI"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
        <div className="scroller results gl-results">
          {results.map(({ paper: f, matches }) => {
            const sources = copies.get(f.id)
            const first =
              sources?.find((s) => matches.some((m) => m.project.id === s.project.id)) ?? sources?.[0]
            return (
              <div className="list-row" key={f.id}>
                <Bibliography copies={matches} names={names} />
                <div className="actions">
                  {first && (
                    <button
                      className="ghost"
                      onClick={() => choose({ targetId: p.id, paperId: f.id, originId: first.project.id })}
                    >
                      带入阅读记录
                    </button>
                  )}
                  <button className="btn" onClick={() => add(f)}>
                    {current.has(f.id) ? '打开' : removed.has(f.id) ? '恢复到当前项目' : '加入当前项目'}
                  </button>
                </div>
              </div>
            )
          })}
          {!results.length && <p className="muted">未找到文献</p>}
        </div>
      </TaskPanel>
      {selected && selected.targetId === p.id && (
        <ReadingTransferDialog
          target={p}
          copies={copies.get(selected.paperId) ?? []}
          initial={selected.originId}
          names={names}
          edit={edit}
          close={() => choose(undefined)}
          open={(focus) => {
            onClose()
            go(paperTab(selected.paperId), focus)
          }}
        />
      )}
    </>
  )
}
