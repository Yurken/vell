import { useState } from 'react'
import { hasResult } from './comparisonData'
import { FlaskConical } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { paperTab } from '../../shared/model'
import type { Project, Run, Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { RunUses } from './RunUses'
import { RunDetails } from './RunDialogs'

type Props = { project: Project; runId: string; openRun: (id: string) => void }
export function RunLink({ project, runId, openRun }: Props) {
  const run = project.runs.find((r) => r.id === runId)
  if (!run) return <span className="muted">原始记录未找到</span>
  return (
    <button className="cite" onClick={() => openRun(runId)}>
      <FlaskConical />
      <span className="cut">实验 · {run.name}</span>
    </button>
  )
}

export function RunLinks({ project, runIds, openRun }: Omit<Props, 'runId'> & { runIds: string[] }) {
  if (!runIds.length) return null
  return (
    <details className="exp-origin">
      <summary>汇总来源 · {runIds.length} 条实验</summary>
      <div className="stack">
        {runIds.map((id) => (
          <RunLink project={project} runId={id} openRun={openRun} key={id} />
        ))}
      </div>
    </details>
  )
}

export function RunPreview({
  project,
  run: initial,
  openSource,
  onInsert,
  pick,
  onClose,
}: {
  project: Project
  run: Run
  openSource: (s: Source) => void
  pick?: (hit: Hit) => void
  onInsert?: (run: Run) => void
  onClose: () => void
}) {
  const [selected, setSelected] = useState('')
  const run = project.runs.find((r) => r.id === selected) ?? initial
  return (
    <Dialog title="运行记录" onClose={onClose}>
      <RunDetails
        project={project}
        run={run}
        openRelated={setSelected}
        openPaper={
          pick
            ? (id) => {
                const paper = project.papers.find((item) => item.id === id)
                if (!paper) return
                onClose()
                pick({ title: paper.title, category: '文献', tab: paperTab(id), fromRunId: run.id })
              }
            : undefined
        }
        openSource={(s) => {
          onClose()
          openSource(s)
        }}
      />
      {pick && <RunUses key={run.id} project={project} run={run} pick={pick} close={onClose} />}
      {hasResult(run) && onInsert && (
        <div className="actions">
          <button
            className="btn primary"
            onClick={() => {
              onClose()
              onInsert(run)
            }}
          >
            用于文稿
          </button>
        </div>
      )}
    </Dialog>
  )
}
