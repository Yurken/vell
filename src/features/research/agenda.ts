import type { Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { dateValue } from '../venues/shared'
import { due } from './shared'

export const periods = ['全部', '逾期', '临近'] as const
export type Period = (typeof periods)[number]
export const horizon = 7
export const titleLimit = 48

export type Deadline = {
  key: string
  date: string
  days: number
  hit: Hit
}

// Use local calendar days for "today", then compare civil dates independently of DST.
export function localDay(now = new Date()) {
  const year = String(now.getFullYear()).padStart(4, '0')
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return year + '-' + month + '-' + String(now.getDate()).padStart(2, '0')
}
export function agenda(project: Project, today = localDay()) {
  const plans = new Map(project.plans?.map((x) => [x.id, x]))
  const entries = new Map(project.submissions.map((s) => [s.id, s]))
  const start = Date.parse(today)
  const rows: Deadline[] = []
  for (const { date, text, planId, submissionId } of due(project)) {
    if (!dateValue(date)) continue
    const days = (Date.parse(date) - start) / 86_400_000
    const plan = plans.get(planId)
    const entry = entries.get(submissionId)
    let hit: Hit
    if (planId && plan) {
      const kind = ['假设', '开放问题', '任务', '学习路线'].includes(plan.kind) ? ' · ' + plan.kind : ''
      hit = { tab: 'home', planId, category: '研究计划' + kind, title: text }
    } else if (submissionId && entry) {
      const round = entry.round && Number.isSafeInteger(entry.round) && entry.round > 0 ? entry.round : 1
      hit = {
        tab: 'submission',
        review: { submissionId },
        category: '投稿 · 第 ' + round + ' 轮 · ' + entry.status,
        title: text,
      }
    } else continue
    hit.title = calendarTitle(hit)
    rows.push({ key: planId ? 'plan-' + planId : 'submission-' + submissionId, date, days, hit })
  }
  return rows
}

export function inPeriod(row: Deadline, period: Period) {
  if (period === '逾期') return row.days < 0
  if (period === '临近') return row.days >= 0 && row.days <= horizon
  return true
}

export function relativeDay(days: number) {
  if (days < 0) return '逾期 ' + -days + ' 天'
  if (days === 0) return '今天'
  if (days === 1) return '明天'
  return days + ' 天后'
}

// Plan text is freeform. Offer the first nonempty line only, never the full body.
function calendarTitle(hit: Hit) {
  const line = hit.title
    .trim()
    .split(/[\r\n\u2028\u2029]/u, 1)[0]
    .trim()
  if (!hit.planId) return line
  const chars = Array.from(line)
  return chars.length <= titleLimit ? line : chars.slice(0, titleLimit).join('') + '…'
}
