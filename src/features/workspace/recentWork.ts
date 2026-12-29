import type { Project } from '../../shared/model'
import { duplicateRunNames } from '../experiments/runNames'
import { diagnose } from '../tools/shared'
import type { Hit } from './shared'
export { recentPlaces, projectPosition } from './recentPosition'
export { rememberRun } from './recentRuns'

export function pendingChecks(p: Project): Hit[] {
  const rows: Hit[] = []
  const old = new Set(p.submissions.map((s) => s.previousId))
  for (const s of p.submissions) {
    if (old.has(s.id) || s.status === '录用' || s.status === '退稿') continue
    for (const comment of s.comments) {
      if (!comment.resolved)
        rows.push({
          tab: 'submission',
          title: comment.text,
          category: s.venue + (comment.recheck ? ' · 需复核' : ' · 待回复'),
          review: { submissionId: s.id, commentId: comment.id },
        })
    }
  }
  for (const draft of p.drafts) {
    if (!draft.blocks.some((b) => b.text.trim())) continue
    for (const issue of diagnose(p, draft)) {
      if (!['原文已移除', '原文缺失', '实验记录缺失', '待补内容', '数字未关联来源'].includes(issue.category))
        continue
      rows.push({ ...issue, category: draft.title + ' · ' + issue.category })
    }
  }
  const names = duplicateRunNames(p.runs)
  const retried = new Set(p.runs.filter((r) => r.retry).map((r) => r.previousId))
  const registered = new Set(p.runs.filter((r) => r.outcome).map((r) => r.previousId))
  for (const run of p.runs) {
    const title = names.get(run.id) ?? run.name
    if (run.status === '计划中' && !registered.has(run.id))
      rows.push({ title, category: '实验待登记', tab: 'experiments', runId: run.id })
    if (run.status === '失败' && !retried.has(run.id))
      rows.push({ title, category: '实验失败', tab: 'experiments', runId: run.id })
  }
  return rows
}
