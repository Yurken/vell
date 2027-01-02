import { Copy, Pencil, RotateCcw } from 'lucide-react'
import { TaskPanel } from '../../shared/ui'
import { paperTab } from '../../shared/model'
import type { Attachment, EditProject, Go, Prepare, Project, Run, Source } from '../../shared/model'
import { supplementResults, supplementStatus } from '../submission/supplement'
import { pendingSupplementRun } from '../submission/supplementTrack'
import type { Hit } from '../workspace/shared'
import { OutcomeAction } from './OutcomeAction'
import { RunUses } from './RunUses'
import { retryPlan } from './recordChanges'
import { RunDetails } from './RunDialogs'
import { analysisRequest, hasResult } from './comparisonData'
import { linkedRun, type RunInput } from './shared'

type Props = {
  project: Project
  run: Run
  edit: EditProject
  go: Go
  pick?: (hit: Hit) => void
  prepare: Prepare
  onInsertRun: (run: Run, image?: Attachment) => void
  openSource: (s: Source, fromRunId?: string) => void
  change: (r: RunInput) => void
  openRelated: (id: string) => void
  previewReply: (id: string) => void
  close: () => void
}

export function ExperimentDetails({
  project,
  run,
  edit,
  go,
  pick,
  prepare,
  onInsertRun,
  openSource,
  change,
  openRelated,
  previewReply,
  close,
}: Props) {
  const review = supplementStatus(project)
  const locked = linkedRun(project, run.id)
  const previous = project.runs.find((r) => r.id === run.previousId)
  const plan = project.plans?.find((p) => p.id === run.planId)
  function copy() {
    const item: RunInput & Partial<Pick<Run, 'id' | 'created'>> = {
      ...run,
      name: run.name + ' 副本',
      previousId: run.id,
    }
    delete item.id
    delete item.created
    delete item.retry
    delete item.outcome
    delete item.expected
    delete item.attachments
    change(item)
  }
  return (
    <TaskPanel title="运行记录" onClose={close}>
      <RunDetails
        project={project}
        run={run}
        openSource={(source) => {
          close()
          openSource(source, run.id)
        }}
        openRelated={openRelated}
        onStudy={
          pick &&
          ((studyId, source) => {
            close()
            pick({
              studyId,
              source,
              tab: paperTab(source.paperId),
              fromRunId: run.id,
              category: '研读',
              title: '复现提纲',
            })
          })
        }
        edit={edit}
        openPaper={(id) => {
          close()
          if (pick)
            pick({
              tab: paperTab(id),
              fromRunId: run.id,
              category: '文献',
              title: project.papers.find((paper) => paper.id === id)?.title ?? '文献',
            })
          else go(paperTab(id))
        }}
        insertImage={(file) => {
          close()
          onInsertRun(run, file)
        }}
      />
      {pick && <RunUses key={run.id} project={project} run={run} pick={pick} close={close} />}
      {review?.target && !review.blocked && supplementResults(project).some((r) => r.id === run.id) && (
        <div className="row exp-review">
          <span className="fill cut">
            {review.target.entry.venue} · 第 {review.task.round} 轮 · 意见 {review.target.number}
          </span>
          <button
            className="btn"
            onClick={() => {
              close()
              previewReply(run.id)
            }}
          >
            引用到审稿回复
          </button>
        </div>
      )}
      {locked && (
        <p className="hint">
          {pendingSupplementRun(project, run.id)
            ? '补充实验正在跟踪这条记录，副本不参与跟踪。'
            : '本次实验已有引用或后续版本，复制后可修改实验内容。'}
        </p>
      )}
      <div className="actions">
        {plan && (
          <button
            className="ghost"
            onClick={() => {
              if (pick) {
                close()
                pick({
                  tab: 'home',
                  planId: plan.id,
                  fromRunId: run.id,
                  category: plan.kind,
                  title: plan.versions[0]?.text ?? '研究计划',
                })
                return
              }
              edit((p) => {
                p.planId = plan.id
              })
              close()
              go('home')
            }}
          >
            打开研究计划
          </button>
        )}
        {previous && (
          <button
            className="ghost"
            onClick={() => {
              edit((p) => {
                p.compareRuns = [previous.id, run.id]
              })
              close()
              requestAnimationFrame(() =>
                document.querySelector('.exp-comparison')?.scrollIntoView({ block: 'nearest' }),
              )
            }}
          >
            对比上版
          </button>
        )}
        <button
          className="ghost"
          onClick={() => {
            close()
            prepare(analysisRequest([run]))
          }}
        >
          分析实验
        </button>
        {!locked && (
          <button className="btn" onClick={() => change(run)}>
            <Pencil />
            编辑
          </button>
        )}
        <button className="btn" onClick={copy}>
          <Copy />
          复制记录
        </button>
        {run.status === '计划中' && (
          <OutcomeAction key={run.id} project={project} edit={edit} run={run} open={openRelated} supplement />
        )}
        {run.status === '失败' && (
          <button className="btn primary" onClick={() => change(retryPlan(run))}>
            <RotateCcw />
            计划复跑
          </button>
        )}
        {hasResult(run) && (
          <button
            className="btn primary"
            onClick={() => {
              close()
              onInsertRun(run)
            }}
          >
            用于文稿
          </button>
        )}
      </div>
    </TaskPanel>
  )
}
