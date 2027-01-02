import type { PlanItem, PlanVersion, Project, Source } from '../../shared/model'
import { Cite, TaskPanel } from '../../shared/ui'

type Sources = { project: Project; openSource: (s: Source) => void }

export function PlanSources({ project, openSource, version }: Sources & { version: PlanVersion }) {
  return version.sources.map(({ kind, source }, i) => (
    <div key={i} className="row">
      <span className={kind === '反例' ? 'red' : 'muted'}>{kind}</span>
      <Cite project={project} source={source} onOpen={openSource} />
    </div>
  ))
}

type Props = Sources & {
  plan: PlanItem
  close: () => void
  revision?: number
  openPlan?: () => void
}

export function PlanVersions({ plan, project, openSource, close, revision, openPlan }: Props) {
  return (
    <TaskPanel title="计划版本" onClose={close}>
      {plan.versions.map((version, i) => {
        const number = plan.versions.length - i
        if (revision && revision !== number) return null
        return (
          <div key={number} className="stack">
            <span className="muted">
              版本 {number} · {new Date(version.created).toLocaleString()}
            </span>
            <p className="prose">{version.text}</p>
            <PlanSources project={project} openSource={openSource} version={version} />
          </div>
        )
      })}
      {openPlan && (
        <div className="actions">
          <button className="btn" onClick={openPlan}>
            查看当前计划
          </button>
        </div>
      )}
    </TaskPanel>
  )
}
