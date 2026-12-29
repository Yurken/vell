import type { Block, Project, Run } from '../../shared/model'
import type { Hit } from '../workspace/shared'

type Reading = Pick<Run, 'name' | 'result'>
type Saved = { when: '版本中' | '送审时' | '归档时' | '上次核对时'; run?: Reading }
export type RunUse = {
  key: string
  hit: Hit
  context?: string
  saved?: Saved
}

export function refersToRun(block: Pick<Block, 'runId' | 'runIds'>, id: string) {
  return block.runId === id || !!block.runIds?.includes(id)
}

// Keep exclusions discoverable without treating them as evidence or locking the run.
function context(block: Block, id: string) {
  const summary = block.metricSummary
  const row = summary?.rows.find((item) => item.id === id)
  if (summary && row)
    return row.reason
      ? '汇总排除 · ' + row.reason
      : '汇总纳入 · ' + block.runIds!.length + '/' + summary.rows.length + ' 次'
  if (block.runIds?.includes(id)) return '汇总来源 · ' + new Set(block.runIds).size + ' 条'
}

function saved(when: Saved['when'], run?: Reading): Saved {
  return { when, run: run && { name: run.name, result: run.result } }
}

export function runUses(project: Project, id: string): RunUse[] {
  if (!id || !project.runs.some((run) => run.id === id)) return []
  const rows: RunUse[] = []
  for (const draft of project.drafts) {
    const prior = draft.frozenRuns?.find((run) => run.id === id)
    draft.blocks.forEach((block, i) => {
      const usage = context(block, id)
      if (!usage && !refersToRun(block, id)) return
      rows.push({
        key: 'draft:' + draft.id + ':' + block.id,
        hit: {
          title: block.text,
          category: '文稿 · ' + draft.title + ' · 第 ' + (i + 1) + ' 段',
          tab: 'write',
          draftId: draft.id,
          passage: { blockId: block.id, offset: 0, length: 0 },
          fromRunId: id,
        },
        context: usage,
        saved: prior && refersToRun(block, id) ? saved('版本中', prior) : undefined,
      })
    })
  }

  const archived = new Set(project.submissions.map((entry) => entry.previousId))
  for (const entry of project.submissions) {
    const submissionId = entry.id
    const label = entry.venue + ' · 第 ' + (entry.round ?? 1) + ' 轮'
    const copy = entry.snapshot
    const stored = copy?.runs?.find((run) => run.id === id)
    copy?.blocks.forEach((block, i) => {
      const usage = context(block, id)
      if (!usage && !refersToRun(block, id)) return
      rows.push({
        key: 'submitted:' + submissionId + ':' + block.id,
        hit: {
          title: block.text,
          category: '送审稿 · ' + label + ' · 第 ' + (i + 1) + ' 段',
          tab: 'submission',
          review: { submissionId },
          submitted: true,
          submittedBlockId: block.id,
          fromRunId: id,
        },
        context: usage,
        saved: refersToRun(block, id) ? saved('送审时', stored) : undefined,
      })
    })
    const locked = archived.has(submissionId)
    entry.comments.forEach((comment, i) => {
      if (comment.runId !== id) return
      const prior = comment.reviewed?.run
      rows.push({
        key: 'comment:' + submissionId + ':' + comment.id,
        hit: {
          title: comment.text,
          category: '审稿意见 · ' + label + ' · 意见 ' + (i + 1),
          tab: 'submission',
          review: { submissionId, commentId: comment.id },
          fromRunId: id,
        },
        context: locked ? '已归档' : comment.recheck ? '待复核' : comment.resolved ? '已处理' : '待回复',
        saved: locked ? saved('归档时', prior) : prior && saved('上次核对时', prior),
      })
    })
  }
  return rows
}
