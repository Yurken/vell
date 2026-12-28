import { archiveReviewEvidence } from './reviewState'
import { hasResult } from '../experiments/comparisonData'
import { uid, type AssistantMaterial, type Project, type Submission, type Draft } from '../../shared/model'

export type NextRound = {
  venueUrl?: string
  transfer: boolean
  venue: string
  deadline: string
  carry: boolean
}
type Checklist = NonNullable<Submission['checklist']>

export function checklist(entry: Submission): Checklist {
  return (
    entry.checklist ??
    ['稿件格式与字数', '引文与书目', '图表及补充材料', '作者信息与匿名要求', '投稿信与声明'].map(
      (label, index) => ({ id: String(index), label, done: false }),
    )
  )
}

export function archived(project: Project, id: string) {
  return project.submissions.some((s) => s.previousId === id)
}

// A later round links back without modifying the previous manuscript or its review record.
export function advance(project: Project, id: string, options: NextRound) {
  const previous = project.submissions.find((s) => s.id === id)
  if (!previous || !previous.snapshot || archived(project, id)) return false
  if (!project.drafts.some((d) => d.id === previous.draftId)) return false
  const venue = options.transfer ? options.venue.trim() : previous.venue
  if (!venue || (options.transfer && venue === previous.venue)) return false
  const next: Submission = {
    id: uid(),
    previousId: id,
    venueUrl: options.transfer ? options.venueUrl : previous.venueUrl,
    materials: previous.materials?.abstract
      ? { abstract: previous.materials.abstract, letter: '', review: '' }
      : undefined,
    venue,
    deadline: options.deadline,
    draftId: previous.draftId,
    status: options.transfer ? '准备中' : '返修',
    round: options.transfer ? 1 : (previous.round ?? 1) + 1,
    checklist: options.transfer
      ? undefined
      : checklist(previous).map(({ label }) => ({ id: uid(), label, done: false })),
    comments:
      !options.transfer && options.carry
        ? previous.comments.filter((c) => !c.resolved).map((c) => ({ ...c, id: uid() }))
        : [],
  }
  archiveReviewEvidence(project, previous)
  project.submissions.unshift(next)
  project.review = { submissionId: next.id, commentId: next.comments[0]?.id }
  return true
}

export function submissionRequest(draft: Draft, entry: Submission, letter: boolean | 'abstract') {
  const text = draft.blocks
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join('\n\n')
  const field = letter === 'abstract' ? 'abstract' : letter ? 'letter' : 'review'
  const submissionTarget = { submissionId: entry.id, draftId: draft.id, venue: entry.venue, field } as const
  return {
    prompt:
      letter === 'abstract'
        ? '根据文稿起草投稿摘要，说明研究问题、方法、主要结果和局限。保留原始数值，不补写缺失信息。只输出摘要正文。'
        : letter
          ? '请起草一封投稿信，说明研究问题、主要发现及与投稿方向的关系。作者、利益冲突和原创声明中待核实的信息请留空。'
          : '请对文稿做投稿前检查，按研究问题、方法、证据和表述列出具体问题。逐条标明所在段落、原句和修改建议，区分必要修改和可选修改。',
    materials: [
      { label: '投稿目标', text: entry.venue, submissionTarget },
      { label: '文稿 · ' + draft.title, text },
    ],
  }
}

export function reviewCopy(project: Project, entry: Submission) {
  if (entry.snapshot) return entry.snapshot
  if ((entry.round ?? 1) > 1) return project.submissions.find((s) => s.id === entry.previousId)?.snapshot
}

export function replyRequest(project: Project, entry: Submission, comment: Submission['comments'][number]) {
  const draft = project.drafts.find((d) => d.id === entry.draftId)
  const live = draft?.blocks.find((b) => b.id === comment.blockId)
  const original = reviewCopy(project, entry)?.blocks.find((b) => b.id === comment.blockId)
  const run = project.runs.find((r) => r.id === comment.runId)
  const materials: AssistantMaterial[] = [{ label: '审稿意见', text: comment.text }]
  if (original?.text) materials.push({ label: '送审原文', text: original.text })
  if (live?.text && live.text !== original?.text) materials.push({ label: '当前段落', text: live.text })
  if (run && hasResult(run)) materials.push({ label: '实验 · ' + run.name, text: run.result })
  if (comment.reply.trim()) materials.push({ label: '回复草稿', text: comment.reply })
  return {
    prompt:
      '请根据所选材料起草对这条审稿意见的回复，说明已核实的修改和依据。未完成的实验与缺少的证据单列，不能写成已完成。只提供回复文本。',
    materials,
  }
}
