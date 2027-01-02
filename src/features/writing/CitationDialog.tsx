import { useState } from 'react'
import { X } from 'lucide-react'
import { currentDraft, type Block, type Project, type EditProject, type Source } from '../../shared/model'
import { TaskPanel, IconButton } from '../../shared/ui'
import { anchorKey } from '../reader/annotations'
import { replaceCitations } from './citationEdit'
import { blockPreview } from './figureRules'
import { PdfCitationPicker } from './PdfCitationPicker'
import { CitationKinds, ExistingRuns, RunCitationPicker } from './RunCitationPicker'
import { noRunChanges, resolveRunLinks } from './runCitations'
import { runIds } from './versionEvidence'

type Props = { project: Project; edit: EditProject; block: Block; close: () => void }
export function CitationDialog({ project, edit, block, close }: Props) {
  const [baseline] = useState(() => structuredClone(block))
  const [origin] = useState({ projectId: project.id, draftId: project.draftId })
  const [experiments, toggle] = useState(!project.papers.length)
  const [runs, change] = useState(noRunChanges)
  const [selection, set] = useState<Source[]>(baseline.extraSources ?? [])
  const [removeBooks, remove] = useState<string[]>([])
  const [error, fail] = useState('')
  const draft = currentDraft(project)
  const linked = !baseline.metricSummary && !!runIds(baseline).length
  const canPick = !baseline.metricSummary && !!project.runs.length
  const runChanges = runs.add.length + runs.remove.length
  const issue = runChanges ? resolveRunLinks(project, draft, baseline, runs).issue : undefined
  const books = (baseline.referenceIds ?? []).filter((id) => !removeBooks.includes(id))
  const changed =
    !!runChanges ||
    !!removeBooks.length ||
    JSON.stringify(selection) !== JSON.stringify(baseline.extraSources ?? [])
  function label(s: Source) {
    return (
      (draft.frozenPapers?.find((f) => f.id === s.paperId)?.title ??
        project.papers.find((f) => f.id === s.paperId)?.title ??
        '已移除文献') +
      ' · 第 ' +
      s.page +
      ' 页'
    )
  }
  function save() {
    let done = false
    edit((p) => {
      if (p.id !== origin.projectId || p.draftId !== origin.draftId) return
      done = replaceCitations(p, currentDraft(p), baseline, selection, runs, removeBooks)
    })
    if (!done) return fail('段落或来源已变更，请重新选择。')
    close()
  }
  return (
    <TaskPanel title="段落引用" onClose={close}>
      <div className="cut" title={baseline.text}>
        {blockPreview(baseline)}
      </div>
      {(baseline.source ||
        baseline.web ||
        !!books.length ||
        selection.length > 0 ||
        linked ||
        !!runs.add.length) && (
        <div className="scroller citation-list">
          {books.map((id) => {
            const ref =
              draft.frozenPapers?.find((r) => r.id === id) ?? project.papers.find((r) => r.id === id)
            const name = (ref?.bibKey || '书目') + ' · ' + (ref?.title || '题名待补')
            return (
              <div className="row" key={id}>
                <span className="fill cut">{name}</span>
                <IconButton label={'移除引用 · ' + name} onClick={() => remove([...removeBooks, id])}>
                  <X />
                </IconButton>
              </div>
            )
          })}
          {baseline.source && (
            <div className="row">
              <span className="muted">原出处</span>
              <span className="cut" title={baseline.source.quote}>
                {label(baseline.source)}
              </span>
            </div>
          )}
          {baseline.web && (
            <div className="row">
              <span className="muted">网页</span>
              <span className="cut">{baseline.web.title}</span>
            </div>
          )}
          {selection.map((s, i) => (
            <div key={anchorKey(s)} className="row">
              <div className="fill cut" title={s.quote}>
                {label(s)}
                {s.quote && <span className="muted"> · {s.quote}</span>}
              </div>
              <IconButton
                label={'移除引用 · ' + label(s)}
                onClick={() => set(selection.filter((_, j) => j !== i))}
              >
                <X />
              </IconButton>
            </div>
          ))}
          {(linked || !!runs.add.length) && (
            <ExistingRuns project={project} block={baseline} changes={runs} change={change} />
          )}
        </div>
      )}
      {canPick && <CitationKinds experiments={experiments} select={toggle} />}
      {canPick && experiments ? (
        <RunCitationPicker
          project={project}
          block={baseline}
          selection={runs.add}
          change={(add) => change({ ...runs, add })}
        />
      ) : (
        <PdfCitationPicker project={project} baseline={baseline} selection={selection} set={set} />
      )}
      {(issue || error) && <span role="alert">{issue || error}</span>}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!changed || !!issue} onClick={save}>
          保存引用
        </button>
      </div>
    </TaskPanel>
  )
}
