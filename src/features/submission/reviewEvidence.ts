import type { Project, Submission, AssistantMaterial } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { terms } from '../search/ranking'
import { absentFields, requestedFields } from './reviewConditions'
import { archived } from './revisions'
import { type Comment, updateComment } from './shared'

export type RecordItem = {
  kind: '实验' | '段落'
  id: string
  title: string
  text: string
  linked: boolean
  state: string
  available: boolean
  missing: string[]
}
export function recordsFor(p: Project, s: Submission, c: Comment) {
  const draft = p.drafts.find((d) => d.id === s.draftId)
  const fields = requestedFields(c.text)
  const runs: RecordItem[] = p.runs.map((r) => {
    const ready = hasResult(r)
    const state = ready
      ? '已记录'
      : r.status === '计划中'
        ? '计划中 · 待运行'
        : r.status === '失败'
          ? '失败 · 待复核'
          : '结果未记录'
    return {
      kind: '实验',
      id: r.id,
      title: r.name,
      text: ready ? r.result : '',
      linked: c.runId === r.id,
      state,
      available: ready,
      missing: absentFields(fields, r),
    }
  })
  const paragraphs: RecordItem[] = []
  for (const [i, b] of (draft?.blocks ?? []).entries()) {
    if (b.section || !b.text.trim()) continue
    paragraphs.push({
      kind: '段落',
      id: b.id,
      title: '第 ' + (i + 1) + ' 段',
      text: b.text,
      linked: c.blockId === b.id,
      state: '',
      available: true,
      missing: [],
    })
  }
  return { runs, paragraphs }
}

const common = new Set(
  '请补 补充 请说 说明 请提 提供 请给 给出 建议 方法 研究 本文 请在 结果 实验 please provide the an on of with for results experiment experiments and to'.split(
    ' ',
  ),
)
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().trim()
const words = (s: string) =>
  terms(normalize(s).replace(/([\p{N}\p{Script=Latin}])(?=\p{Script=Han})/gu, '$1 '))
    .map((word) => word.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean)

// A shared term only helps locate a passage. Ranking never asserts that it answers the comment.
export function matchRecords(rows: RecordItem[], query: string, all: boolean) {
  const exact = normalize(query)
  const keys = new Set(words(query).filter((word) => word.length > 1 && !common.has(word)))
  return rows
    .flatMap((row) => {
      const value = row.kind === '实验' ? row.title + ' ' + row.text : row.text
      const matches = [...new Set(words(value).filter((word) => keys.has(word)))]
      if (exact && normalize(value).includes(exact) && !matches.includes(exact)) matches.unshift(exact)
      const named =
        row.kind === '实验' && normalize(row.title).length > 1 && exact.includes(normalize(row.title))
      if (named && !matches.includes(row.title)) matches.unshift(row.title)
      if (!all && !row.linked && !matches.length) return []
      return [{ row, matches, score: matches.length + (named ? 3 : 0) }]
    })
    .sort(
      (a, b) =>
        Number(b.row.linked) - Number(a.row.linked) ||
        b.score - a.score ||
        Number(b.row.available) - Number(a.row.available),
    )
}

export function reviewTarget(p: Project, s: Submission, c: Comment) {
  return {
    projectId: p.id,
    submissionId: s.id,
    draftId: s.draftId,
    commentId: c.id,
    baseline: JSON.stringify(c),
  }
}
export type ReviewTarget = ReturnType<typeof reviewTarget>

export function associate(p: Project, target: ReviewTarget, items: RecordItem[]) {
  if (
    p.id !== target.projectId ||
    archived(p, target.submissionId) ||
    p.review?.submissionId !== target.submissionId ||
    p.review.commentId !== target.commentId
  )
    return false
  const s = p.submissions.find((s) => s.id === target.submissionId && s.draftId === target.draftId)
  const c = s?.comments.find((c) => c.id === target.commentId)
  if (!s || !c || JSON.stringify(c) !== target.baseline || !items.length) return false
  const current = recordsFor(p, s, c)
  const fields: Pick<Comment, 'runId' | 'blockId'> = {}
  for (const item of items) {
    const rows = item.kind === '实验' ? current.runs : current.paragraphs
    const row = rows.find((r) => r.id === item.id)
    if (!row?.available || row.linked || JSON.stringify(item) !== JSON.stringify(row)) return false
    const key = item.kind === '实验' ? 'runId' : 'blockId'
    if (fields[key]) return false
    fields[key] = row.id
  }
  updateComment(c, fields)
  if (p.review.filter === 'resolved') p.review.filter = 'all'
  return true
}

// Only literal, reviewed text. Do not project an entire Run or inherit a paragraph's hidden anchors.
export function reviewMaterials(comment: Comment, items: RecordItem[]): AssistantMaterial[] {
  const rows: AssistantMaterial[] = [{ label: '审稿意见', text: comment.text }]
  for (const row of items)
    if (row.available && row.text.trim())
      rows.push({
        label: row.kind === '实验' ? '实验结果 · ' + row.title : '当前正文 · ' + row.title,
        text: row.text,
        runId: row.kind === '实验' ? row.id : undefined,
      })
  return rows
}
