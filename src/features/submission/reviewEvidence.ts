import type { Project, Run, Submission, AssistantMaterial } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { duplicateRunNames } from '../experiments/runNames'
import { terms } from '../search/ranking'
import { absentFields, conditionsFor, requestedFields } from './reviewConditions'
import { reviewCopy } from './replyOrigin'
import { currentReview, type ReviewTarget } from './reviewSelection'
export { reviewTarget, type ReviewTarget } from './reviewSelection'
import { type Comment, updateComment } from './shared'

export type RecordItem = {
  kind: '实验' | '段落'
  id: string
  title: string
  displayTitle?: string
  conditions?: ReturnType<typeof conditionsFor>
  text: string
  linked: boolean
  state: string
  metric?: string
  track?: '计划中' | '失败'
  available: boolean
  missing: string[]
}

function localTitle(p: Project, r: Run, conditions: ReturnType<typeof conditionsFor>) {
  const label = duplicateRunNames(p.runs).get(r.id)
  if (!label) return
  // The standard duplicate label includes a group, seed and count when set.
  // For unavailable or withheld fields retain only its run number.
  const hidden = (['seed', 'group', 'sampleCount'] as const).some(
    (key) => String(r[key] ?? '').trim() && !conditions.some((row) => row.key === key),
  )
  if (!hidden) return label
  const next = label.indexOf(' · ', r.name.trim().length + 3)
  return next < 0 ? label : label.slice(0, next)
}

export function recordForRun(p: Project, r: Run, c: Comment): RecordItem {
  const ready = hasResult(r)
  const conditions = conditionsFor(r, c.text)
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
    displayTitle: localTitle(p, r, conditions),
    conditions,
    text: ready ? r.result : '',
    linked: c.runId === r.id,
    state,
    track: r.status === '计划中' || r.status === '失败' ? r.status : undefined,
    available: ready,
    missing: absentFields(requestedFields(c.text), r),
  }
}

export function recordsFor(p: Project, s: Submission, c: Comment) {
  const draft = p.drafts.find((d) => d.id === s.draftId)
  const runs = p.runs.map((r) => recordForRun(p, r, c))
  const paragraphs: RecordItem[] = []
  const sent = new Map(reviewCopy(p, s, c)?.blocks.map((b) => [b.id, b.metricSummary]))
  for (const [i, b] of (draft?.blocks ?? []).entries()) {
    if (b.section || !b.text.trim()) continue
    const summary = b.metricSummary ?? sent.get(b.id)
    paragraphs.push({
      ...(summary && { metric: summary.metric + ' · ' + summary.rule }),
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

// A field and a value entered together should narrow a search, not match every run with that field.
function conditionFilter(query: string, fields: ReturnType<typeof requestedFields>) {
  if (fields.length !== 1) return
  const [key, , pattern] = fields[0]
  if (key === 'environment' || key === 'config') return
  const prefix = query.match(pattern)
  if (prefix?.index !== 0) return
  const term = query.slice(prefix[0].length).match(/^(?:\s*[:=]\s*|\s+)([^\s,;。?!]+)$/)
  if (term) return { key, value: term[1] }
}

// A shared term only helps locate a passage. Ranking never asserts that it answers the comment.
export function matchRecords(rows: RecordItem[], query: string, all: boolean) {
  const exact = normalize(query)
  const fields = requestedFields(query)
  const requested = new Set(fields.map(([key]) => key))
  const filter = conditionFilter(exact, fields)
  const keys = new Set(words(query).filter((word) => word.length > 1 && !common.has(word)))
  return rows
    .flatMap((row) => {
      if (
        filter &&
        row.kind === '实验' &&
        !all &&
        !row.linked &&
        !row.conditions?.some((c) => c.key === filter.key && normalize(c.value) === filter.value)
      )
        return []
      const value =
        row.kind === '实验'
          ? (row.displayTitle ?? row.title) + ' ' + row.text
          : row.text + (row.metric ? ' 指标汇总 ' + row.metric : '')
      const matches = [...new Set(words(value).filter((word) => keys.has(word)))]
      if (exact && normalize(value).includes(exact) && !matches.includes(exact)) matches.unshift(exact)
      if (
        row.displayTitle &&
        /^第\s*\d+\s*次$/.test(exact) &&
        normalize(row.displayTitle).replace(/\s/g, '').includes(exact.replace(/\s/g, '')) &&
        !matches.includes(exact)
      )
        matches.unshift(exact)
      let direct = 0
      for (const { key, label, value } of row.conditions ?? []) {
        const text = normalize(value)
        const byValue = !!exact && (text.includes(exact) || keys.has(text))
        if (!requested.has(key) && !byValue && (!exact || !normalize(label + ' ' + value).includes(exact)))
          continue
        if (byValue) direct += text === exact ? 3 : 1
        if (!matches.includes(label)) matches.push(label)
      }
      const named =
        row.kind === '实验' && normalize(row.title).length > 1 && exact.includes(normalize(row.title))
      if (named && !matches.includes(row.title)) matches.unshift(row.title)
      if (!all && !row.linked && !matches.length) return []
      return [{ row, matches, score: matches.length + (named ? 3 : 0) + direct }]
    })
    .sort(
      (a, b) =>
        Number(b.row.linked) - Number(a.row.linked) ||
        b.score - a.score ||
        Number(b.row.available) - Number(a.row.available),
    )
}

export function associate(p: Project, target: ReviewTarget, items: RecordItem[]) {
  const active = currentReview(p, target)
  if (!active || !items.length) return false
  const { entry: s, comment: c, review } = active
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
  if (review.filter === 'resolved') review.filter = 'all'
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
