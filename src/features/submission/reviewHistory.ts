import { uid, type HistoricalReviewRound, type Project, type Submission } from '../../shared/model'
import { archived } from './revisions'

// Keep a single copy on the imported submission. A transfer starts a new
// review series, so never infer continuity from the venue or manuscript.
export function reviewHistory(project: Project, entry: Submission): HistoricalReviewRound[] | undefined {
  let cursor: Submission | undefined = entry
  if (cursor.historicalReviews?.length) return cursor.historicalReviews
  if (!cursor.previousId || (cursor.round ?? 1) === 1) return
  const submissions = new Map(project.submissions.map((s) => [s.id, s]))
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor.id)) {
    if (cursor.historicalReviews?.length) return cursor.historicalReviews
    if (!cursor.previousId || (cursor.round ?? 1) === 1) return
    seen.add(cursor.id)
    cursor = submissions.get(cursor.previousId)
  }
}

export function findReviews(rounds: HistoricalReviewRound[], query: string) {
  const term = query.trim().toLowerCase()
  if (!term) return rounds
  return rounds.flatMap((round) => {
    const comments = round.comments.filter((c) =>
      [c.reviewer, c.text, c.reply].some((s) => s.toLowerCase().includes(term)),
    )
    return comments.length ? [{ ...round, comments }] : []
  })
}

// Check the live entry on every action. A repeated click, a carried comment
// or a restored workspace should all lead back to the same editable copy.
export function bringReview(project: Project, submissionId: string, originalId: string) {
  const entry = project.submissions.find((s) => s.id === submissionId)
  if (!entry) return false
  const history = reviewHistory(project, entry)
  const original = history
    ?.find((round) => round.comments.some((c) => c.id === originalId))
    ?.comments.find((c) => c.id === originalId)
  if (!original) return false
  let current = entry.comments.find((c) => c.historicalCommentId === originalId)
  if (!current) {
    if (archived(project, entry.id) || !original.text.trim()) return false
    current = { id: uid(), historicalCommentId: originalId, text: original.text, reply: '', resolved: false }
    entry.comments.push(current)
  }
  project.review = { submissionId: entry.id, commentId: current.id }
  return true
}
