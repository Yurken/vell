import { hasResult } from './comparisonData'
import { FlaskConical } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import type { Project, Run, Source } from '../../shared/model'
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

export function RunPreview({
  project,
  run,
  openSource,
  onInsert,
  onClose,
}: {
  project: Project
  run: Run
  openSource: (s: Source) => void
  onInsert?: (run: Run) => void
  onClose: () => void
}) {
  return (
    <Dialog title="运行记录" onClose={onClose}>
      <RunDetails
        project={project}
        run={run}
        openSource={(s) => {
          onClose()
          openSource(s)
        }}
      />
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
