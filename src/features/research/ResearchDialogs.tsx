import type { EditProject, Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { RecordDialog } from '../experiments/RunDialogs'
import { SourceCellAction } from '../library/SourceCellAction'
import { AddToMindMap } from '../mindmap/AddToMindMap'
import { PlanDialog } from './LazyPlanDialog'
import { usePlanLookup, type useResearch } from './useResearch'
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
  const target = usePlanLookup(project, r.lookup, r.setLookup)
  return (
    <>
      {s && (
        <TaskPanel placement="top" title="处理选区" onClose={r.dismissPlan}>
          <p className="quote">{s.quote || '第 ' + s.page + ' 页框选'}</p>
          <div className="row wrap task-actions">
            {s.quote.trim() && (
              <button className="btn" onClick={() => r.action(s, 'translate')}>
                翻译选区
              </button>
            )}
            <button className="btn" onClick={() => r.action(s, 'mindmap')}>
              加入思维导图
            </button>
            <button className="btn" onClick={() => r.action(s, 'plan')}>
              添加到研究计划
            </button>
            <SourceCellAction
              className="btn"
              project={project}
              edit={edit}
              source={s}
              onSaved={() => r.setSelected(undefined)}
            />
            <button className="btn" onClick={() => r.action(s, 'experiment')}>
              记录复现实验
            </button>
            <button className="btn" onClick={() => r.action(s, 'evidence')}>
              查看证据关系
            </button>
          </div>
        </TaskPanel>
      )}
      {r.mapSource && (
        <AddToMindMap
          project={project}
          edit={edit}
          source={r.mapSource}
          onAdded={r.openMap}
          onClose={r.closeMap}
        />
      )}
      {r.plan && (
        <PlanDialog
          project={project}
          edit={edit}
          source={r.plan}
          targetPlanId={target?.paperId === r.plan.paperId ? target.planId : undefined}
          onLinked={r.linked}
          onClose={r.dismissPlan}
        />
      )}
      {r.recorded && (
        <RecordDialog
          project={project}
          record={r.recorded}
          planning={r.recorded.status === '计划中' && !!r.recorded.repository}
          onClose={() => r.record(undefined)}
          onSave={r.saveRun}
        />
      )}
    </>
  )
}
