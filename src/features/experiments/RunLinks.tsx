import { duplicateRunNames } from './runNames'
import { FlaskConical } from 'lucide-react'
import type { Project } from '../../shared/model'

type Props = { project: Project; runId: string; openRun: (id: string) => void }
export function RunLink({ project, runId, openRun }: Props) {
  const run = project.runs.find((r) => r.id === runId)
  if (!run) return <span className="muted">原始记录未找到</span>
  const label = '实验 · ' + (duplicateRunNames(project.runs).get(runId) ?? run.name)
  return (
    <button className="cite" title={label} onClick={() => openRun(runId)}>
      <FlaskConical />
      <span className="cut">{label}</span>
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
