import type { EditProject, Project } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { RecordDialog } from '../experiments/RunDialogs'
import { PlanDialog } from './PlanDialog'
import type { useResearch } from './useResearch'
export function ResearchDialogs({
  project,
  edit,
  research: r,
}: {
  project: Project
  edit: EditProject
  research: ReturnType<typeof useResearch>
}) {
  const s = r.selected
  return (
    <>
      {s && (
        <Dialog title="处理选区" onClose={() => r.setSelected(undefined)}>
          <p className="quote">{s.quote}</p>
          <button className="list-row" onClick={() => r.action(s, 'translate')}>
            翻译选区
          </button>
          <button className="list-row" onClick={() => r.action(s, 'plan')}>
            添加到研究计划
          </button>
          <button className="list-row" onClick={() => r.action(s, 'experiment')}>
            记录复现实验
          </button>
          <button className="list-row" onClick={() => r.action(s, 'evidence')}>
            查看这篇文献的引用位置
          </button>
        </Dialog>
      )}
      {r.plan && (
        <PlanDialog project={project} edit={edit} source={r.plan} onClose={() => r.setPlan(undefined)} />
      )}
      {r.recorded && (
        <RecordDialog
          project={project}
          record={r.recorded}
          onClose={() => r.record(undefined)}
          onSave={r.saveRun}
        />
      )}
    </>
  )
}
