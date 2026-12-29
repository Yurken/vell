import type { HistoricalReviewRound, Submission } from '../../shared/model'
import { joined, key, type Legacy } from './legacyShared'

function numberOf(value = '') {
  const raw = value.trim()
  const n = Number(raw)
  return /^\d+$/.test(raw) && Number.isSafeInteger(n) && n > 0 ? n : undefined
}

// Review history has a submission/round key only. Versions have no matching key
// and the old editor saved simulated and manual assessments in the same table.
export function importReviewHistory(
  submissions: Map<string, Submission>,
  rows: Legacy['rows'],
  issues: string[],
) {
  const records = rows.review_rounds ?? []
  const comments = rows.review_comments ?? []
  const numbered = new Set(records.map((row) => row.submission_id))
  for (const row of comments) if (row.round?.trim()) numbered.add(row.submission_id)
  const grouped = new Map<Submission, Map<number | undefined, HistoricalReviewRound>>()
  let orphan = 0,
    unassigned = 0,
    current = 0,
    conflicts = 0,
    stored = 0
  function group(submission: Submission, raw = '') {
    const number = numberOf(raw)
    if (!number) unassigned++
    let byRound = grouped.get(submission)
    if (!byRound) {
      byRound = new Map()
      grouped.set(submission, byRound)
    }
    let round = byRound.get(number)
    if (!round) {
      round = { ...(number && { number }), decisions: [], comments: [] }
      byRound.set(number, round)
    }
    return { round, original: !number && raw ? { rawRound: raw } : {} }
  }
  for (const row of records) {
    const submission = submissions.get(row.submission_id)
    if (!submission) {
      orphan++
      continue
    }
    const { round, original } = group(submission, row.round)
    if (round.number && round.decisions.length === 1) conflicts++
    round.decisions.push({
      id: key('round', row),
      verdict: row.verdict || '',
      receivedAt: row.received_at || '',
      ...original,
    })
  }
  for (const row of comments) {
    const submission = submissions.get(row.submission_id)
    if (!submission) {
      orphan++
      continue
    }
    const comment = { id: key('comment', row), reply: row.response || '', resolved: row.resolved === '1' }
    if (!numbered.has(row.submission_id)) {
      // Preserve the previous import for submissions with no round information anywhere.
      submission.comments.push({ ...comment, text: joined(row.reviewer, row.content) })
      current++
      continue
    }
    const { round, original } = group(submission, row.round)
    round.comments.push({ ...comment, reviewer: row.reviewer || '', text: row.content || '', ...original })
    stored++
  }
  let total = 0
  for (const [submission, groups] of grouped) {
    submission.historicalReviews = [...groups.values()].sort((a, b) => (b.number ?? 0) - (a.number ?? 0))
    total += groups.size - Number(groups.has(undefined))
  }
  if (grouped.size)
    issues.push(
      '历史审稿 · ' + total + ' 轮，' + stored + ' 条意见。旧库未区分模拟审稿与正式审稿，按原记录单独保存。',
    )
  if (unassigned) issues.push(unassigned + ' 条审稿记录缺少有效轮次，单独列出，不推断对应关系。')
  if (conflicts) issues.push(conflicts + ' 个轮次有多条审稿结论，全部保留，需核对。')
  if (current) issues.push(current + ' 条意见所属投稿没有轮次信息，沿用旧版方式保留为当前意见。')
  return orphan
}
