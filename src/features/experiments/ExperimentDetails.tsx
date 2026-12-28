import { Copy, Pencil, RotateCcw } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { paperTab } from '../../shared/model'
import type { Attachment, EditProject, Go, Prepare, Project, Run, Source } from '../../shared/model'
import { activeReviewTarget, appendResult, attachResult } from '../submission/shared'
import type { Hit } from '../workspace/shared'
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
  openSource: (s: Source) => void
  change: (r: RunInput) => void
  openRelated: (id: string) => void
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
  close,
}: Props) {
  const review = activeReviewTarget(project)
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
    delete item.attachments
    change(item)
  }
  return (
    <Dialog title="运行记录" onClose={close}>
      <RunDetails
        project={project}
        run={run}
        openSource={openSource}
        openRelated={openRelated}
        edit={edit}
        openPaper={(id) => {
          close()
          go(paperTab(id))
        }}
        insertImage={(file) => {
          close()
          onInsertRun(run, file)
        }}
      />
      {pick && <RunUses key={run.id} project={project} run={run} pick={pick} close={close} />}
      {review &&
        hasResult(run) &&
        (!review.comment.runId || review.comment.runId === run.id) &&
        appendResult(review.comment.reply, run) !== review.comment.reply && (
          <div className="row exp-review">
            <span className="fill cut">
              {review.venue} · 意见 {review.number}
            </span>
            <button
              className="btn"
              onClick={() => {
                edit((p) => {
                  attachResult(p, review.comment.id, run.id)
                })
                close()
                go('submission')
              }}
            >
              引用到审稿回复
            </button>
          </div>
        )}
      {locked && <p className="muted">本次实验已有引用或后续版本，复制后可修改实验内容。</p>}
      <div className="actions">
        {plan && (
          <button
            className="ghost"
            onClick={() => {
              edit((p) => {
                p.planId = plan.id
              })
              close()
              go('plan')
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
    </Dialog>
  )
}
