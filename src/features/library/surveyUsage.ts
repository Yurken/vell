import type { Block, Draft } from '../../shared/model'
import { sameAnchor } from './reviewHistory'
import type { Finding } from './surveyFindings'

export type SurveyUse = { block: Block; index: number; section?: string; changes: string[] }
export type SurveyRow = {
  key: string
  finding: Finding
  number: number
  uses: SurveyUse[]
  status: '新增' | '已写入' | '有变化'
  duplicate: boolean
}
export function surveyKey({ paperId, field }: NonNullable<Block['matrixCell']>) {
  return paperId + ':' + field
}

// Prefer the open manuscript when it already uses any of these cells. Otherwise
// suggest the draft with the most distinct matches, never a frozen submission.
export function suggestedDraft(rows: Finding[], drafts: Draft[], current: string) {
  const keys = new Set(rows.map(surveyKey))
  let best: Draft | undefined
  let count = 0
  for (const d of drafts) {
    const matches = new Set<string>()
    for (const b of d.blocks)
      if (b.matrixCell) {
        const key = surveyKey(b.matrixCell)
        if (keys.has(key)) matches.add(key)
      }
    if (matches.size && d.id === current) return d
    if (matches.size > count) {
      best = d
      count = matches.size
    }
  }
  return best
}

function differences(b: Block, row: Finding) {
  const result: string[] = []
  const next = row.text.trim()
  if (b.surveyText === undefined) {
    // Old manuscripts did not retain a baseline, so neither side is authoritative.
    if (b.text !== next) result.push('稿表有差异')
  } else {
    if (b.text !== b.surveyText) result.push('文稿已改')
    if (next !== b.surveyText) result.push('对比项已改')
  }
  if (!sameAnchor(b.source, row.source)) result.push('出处已改')
  if (b.noteId !== row.noteId) result.push('摘录已改')
  return result
}

export function surveyRows(rows: Finding[], draft?: Draft): SurveyRow[] {
  const items = rows.map<SurveyRow>((finding, i) => ({
    key: surveyKey(finding),
    finding,
    number: i + 1,
    uses: [],
    duplicate: false,
    status: '新增',
  }))
  if (!draft) return items
  const index = new Map(items.map((row) => [row.key, row]))
  let section: string | undefined
  for (const [i, b] of draft.blocks.entries()) {
    if (b.section) section = b.text || '未命名章节'
    if (!b.matrixCell) continue
    const item = index.get(surveyKey(b.matrixCell))
    if (!item) continue
    const changes = differences(b, item.finding)
    item.uses.push({ block: b, index: i, section, changes })
    const next = item.finding.text.trim()
    if ((b.text === next || b.surveyText === next) && sameAnchor(b.source, item.finding.source))
      item.duplicate = true
    // When an approved revision was appended, the earlier passage remains a
    // useful comparison, but the current revision is already in the document.
    item.status = !changes.length || item.status === '已写入' ? '已写入' : '有变化'
  }
  return items
}

export function surveySignature(row: SurveyRow) {
  return JSON.stringify([
    row.finding,
    row.uses.map(({ block }) => [block.id, block.text, block.source, block.noteId, block.surveyText]),
  ])
}
