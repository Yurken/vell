import { newBlock, newDraft, type Draft, type Project } from '../../shared/model'
import { textManuscript } from '../writing/importText'
import { date, key, type Legacy, type Row } from './legacyShared'

function empty(d: Draft) {
  const [block] = d.blocks
  return (
    d.title === '未命名文稿' &&
    !d.versions.length &&
    !d.memo &&
    d.blocks.length === 1 &&
    !block.text &&
    !block.source &&
    !block.extraSources?.length &&
    !block.web &&
    !block.section &&
    !block.runId &&
    !block.runIds?.length &&
    !block.noteId
  )
}

// A compact Markdown file may produce thousands of small blocks. Bound the
// total expansion before creating block ids or cloning the raw text.
type Budget = { available: number }
const encoder = new TextEncoder()
function previewSurvey(raw: string, budget: Budget) {
  if (!raw.trim() || raw.length > Math.min(budget.available, 2 * 1024 * 1024) || raw.includes('\0')) return
  let lines = 0
  for (let i = 0; i < raw.length; i++) {
    if ((raw[i] === '\n' || raw[i] === '\r') && ++lines > 24000) return
  }
  const preview = textManuscript(raw, true)
  if (!preview.blocks.length || preview.blocks.length > 3000) return { title: preview.title, blocks: [] }
  const cost = encoder.encode(raw).byteLength + preview.blocks.length * 96 + 512
  if (cost > budget.available) return { title: preview.title, blocks: [] }
  budget.available -= cost
  return preview
}

function survey(row: Row, budget: Budget) {
  const raw = row.markdown || ''
  const query = row.query || ''
  if (!raw.trim() && !query.trim()) return
  // The old generator often used a generic H1. Keep the question visible in
  // the switcher, and keep an exact Markdown copy before parsing paragraphs.
  const preview = previewSurvey(raw, budget)
  const title = (
    preview?.title && preview.title !== '文献综述' ? preview.title : query.trim() || '文献综述'
  ).slice(0, 250)
  const draft = newDraft(title)
  draft.id = key('survey', row)
  draft.modified = date(row)
  if (query && title !== query && !raw.includes(query)) draft.memo = query
  if (preview?.blocks.length) {
    draft.blocks = preview.blocks.map((block) => newBlock(block.text, !!block.section))
    draft.versions.push({
      id: key('survey-original', row),
      created: draft.modified,
      title,
      label: '原始 Markdown',
      blocks: [newBlock(raw)],
    })
  } else {
    draft.blocks = [newBlock(raw.trim() ? raw : query)]
  }
  return draft
}

export function importSurveys(p: Project, rows: Legacy['rows'], issues: string[]) {
  const surveys: Draft[] = []
  const budget = { available: 12 * 1024 * 1024 }
  let emptyReports = 0,
    rawOnly = 0,
    skipped = 0
  for (const row of rows.surveys ?? []) {
    const draft = survey(row, budget)
    if (!draft) {
      skipped++
      continue
    }
    if (!row.markdown?.trim()) emptyReports++
    else if (!draft.versions.length) rawOnly++
    surveys.push(draft)
  }
  if (skipped) issues.push(skipped + ' 份综述没有 Markdown 或研究问题，留在旧库。')
  if (emptyReports) issues.push(emptyReports + ' 份综述缺少 Markdown，仅保留研究问题。')
  if (rawOnly) issues.push(rawOnly + ' 份综述无法按章节分段，已保留 Markdown 原文。')
  if (!surveys.length) return 0
  if (surveys.length > emptyReports) issues.push('综述中的文献标记保留为文字，未自动关联 PDF。')
  surveys.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))
  if (
    !rows.writing_drafts?.length &&
    !rows.submissions?.length &&
    !p.submissions.length &&
    p.drafts.length === 1 &&
    empty(p.drafts[0])
  ) {
    p.drafts = surveys
    p.draftId = surveys[0].id
  } else p.drafts.push(...surveys)
  return surveys.length
}
