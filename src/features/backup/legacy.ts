import {
  createProject,
  newBlock,
  newDraft,
  type Draft,
  type Project,
  type Source,
  type Submission,
} from '../../shared/model'
import { createPaper } from '../workspace/shared'

type Row = Record<string, string>
export type Legacy = {
  edition: 'com.xiaoyan.desktop' | 'com.researchcopilot.desktop'
  token: string
  bytes: number
  rows: Record<string, Row[]>
  counts: Record<string, number>
}

const key = (table: string, row: Row) => 'xy-' + table + '-' + encodeURIComponent(row.id)
function date(row: Row) {
  const raw = row.updated_at || row.created_at || ''
  const time = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw)
  return Number.isFinite(time) ? time : 0
}
function tags(value = '') {
  try {
    const items = JSON.parse(value)
    if (Array.isArray(items) && items.every((x) => typeof x === 'string')) return items.join(', ')
  } catch {
    /* Older rows also store plain strings. */
  }
  return value
}
// Old reader highlights use normalized { x, y, w, h } rectangles, sometimes one per line.
function rectangles(raw: string): NonNullable<Source['rect']>[] {
  try {
    const value = JSON.parse(raw)
    if (
      !Array.isArray(value) ||
      value.length > 256 ||
      !value.every(
        (r) =>
          r &&
          [r.x, r.y, r.w, r.h].every(Number.isFinite) &&
          r.x >= 0 &&
          r.y >= 0 &&
          r.w > 0 &&
          r.h > 0 &&
          r.x + r.w <= 1 &&
          r.y + r.h <= 1,
      )
    )
      return []
    return value.map(({ x, y, w, h }) => ({ x, y, w, h }))
  } catch {
    return []
  }
}
const joined = (...fields: (string | undefined)[]) => fields.filter(Boolean).join('\n\n')
function blocks(row: Row) {
  const text = [
    row.main_tex || row.content || '',
    row.bibtex,
    row.notes,
    row.tex_files && row.tex_files !== '[]' ? 'TeX 文件清单\n' + row.tex_files : '',
  ]
  return text.filter((x, i) => !i || x).map((t) => newBlock(t))
}
function stage(value: string): Submission['status'] {
  switch (value) {
    case 'accepted':
      return '录用'
    case 'rejected':
      return '退稿'
    case 'revision':
    case 'revising':
      return '返修'
    case 'submitted':
    case 'under_review':
      return '已投稿'
    default:
      return '准备中'
  }
}

function writing(project: Project, rows: Legacy['rows']) {
  const drafts = new Map<string, Draft>()
  let orphan = 0
  for (const row of rows.writing_drafts ?? []) {
    const draft = newDraft(row.project_name || '未命名文稿')
    draft.id = key('draft', row)
    draft.blocks = blocks(row)
    drafts.set(row.id, draft)
  }
  for (const row of rows.writing_versions ?? []) {
    const draft = drafts.get(row.draft_id)
    if (!draft) {
      orphan++
      continue
    }
    draft.versions.push({
      id: key('version', row),
      created: date(row),
      title: draft.title,
      blocks: blocks(row),
    })
  }
  const submissions = new Map<string, Submission>()
  const submitted = new Map<string, Draft>()
  for (const row of rows.submissions ?? []) {
    // Legacy submissions have no draft_id. Keep a separate manuscript instead of guessing one.
    const draft = newDraft(row.title || '投稿稿件')
    draft.id = key('submitted', row)
    const status = stage(row.status)
    if (status === '准备中' && row.status && row.status !== 'writing') {
      draft.blocks.push(newBlock('原投稿状态 · ' + row.status))
    }
    submitted.set(row.id, draft)
    submissions.set(row.id, {
      id: key('submission', row),
      draftId: draft.id,
      venue: row.venue_name || row.title || '未指定',
      deadline: row.deadline || '',
      status,
      comments: [],
    })
  }
  for (const row of rows.paper_versions ?? []) {
    const draft = submitted.get(row.submission_id)
    if (!draft) {
      orphan++
      continue
    }
    draft.versions.push({
      id: key('submitted-version', row),
      created: date(row),
      title: row.label || row.tag || draft.title,
      blocks: blocks(row),
    })
  }
  for (const row of rows.review_comments ?? []) {
    const submission = submissions.get(row.submission_id)
    if (!submission) {
      orphan++
      continue
    }
    submission.comments.push({
      id: key('comment', row),
      text: joined(row.round && '第 ' + row.round + ' 轮', row.reviewer, row.content),
      reply: row.response || '',
      resolved: row.resolved === '1',
    })
  }
  for (const row of [...(rows.submission_checklist ?? [])].sort(
    (a, b) => Number(a.sort_order) - Number(b.sort_order),
  )) {
    const submission = submissions.get(row.submission_id)
    if (!submission) {
      orphan++
      continue
    }
    ;(submission.checklist ??= []).push({
      id: key('check', row),
      label: row.label || '',
      done: row.checked === '1',
    })
  }
  project.submissions = [...submissions.values()]
  if (drafts.size || submitted.size) {
    project.drafts = [...drafts.values(), ...submitted.values()]
    for (const d of project.drafts) d.versions.sort((a, b) => b.created - a.created)
    for (const d of submitted.values())
      if (d.versions.length)
        d.blocks = [...structuredClone(d.versions[0].blocks), ...d.blocks.filter((b) => b.text)]
    project.draftId = project.drafts[0].id
  }
  return orphan
}

export function convertLegacy({ rows, counts, edition }: Legacy) {
  const project = createProject('小妍 · 试迁移')
  const issues: string[] = []
  const topics = new Map((rows.research_interests ?? []).map((row) => [row.id, row.topic]))
  const titles = new Map<string, string>()
  const pdfs = new Map<string, string>()
  const seen = new Map<string, Project['papers'][number]>()
  let missing = 0,
    duplicate = 0,
    outside = 0,
    annotations = 0,
    detached = 0
  const note = (id: string, row: Row, text: string, source?: Source) => {
    project.notes.push({ id: key(id, row), text, source, modified: date(row) })
  }
  for (const row of rows.papers ?? []) {
    const title = row.title || '未命名文献'
    titles.set(row.id, title)
    const citation = {
      title,
      authors: tags(row.authors),
      year: row.year || '',
      doi: row.doi || '',
      tags: tags(row.tags),
      abstract: row.abstract || '',
    }
    if (row.pdfId) pdfs.set(row.id, row.pdfId)
    if (row.pdfId && !seen.has(row.pdfId)) {
      const paper = {
        ...createPaper(row.pdfId, row.pdfName, Number(row.pdfSize)),
        ...citation,
        added: date(row),
      }
      seen.set(row.pdfId, paper)
      project.papers.push(paper)
    } else {
      if (row.pdfId) duplicate++
      else if (row.issue === 'outside') outside++
      else missing++
      ;(project.candidates ??= []).push({ ...citation, id: key('candidate', row) })
    }
    if (row.notes) note('paper', row, joined(title, row.notes))
  }
  if (missing + outside > 0)
    issues.push(missing + outside + ' 篇仅保留书目（外部路径 ' + outside + ' 篇，其余未选、缺失或无效）。')
  const mismatched = rows.papers?.filter((p) => p.issue === 'mismatch') ?? []
  if (mismatched.length) issues.push(mismatched.length + ' 份 PDF 与旧库中的校验值不符，已跳过原件。')
  if (duplicate) issues.push(duplicate + ' 条重复 PDF 的书目保留为候选。')
  for (const row of rows.knowledge_notes ?? []) {
    note(
      'knowledge',
      row,
      joined(row.title, topics.get(row.research_interest_id), row.content, tags(row.tags)),
    )
  }
  for (const table of ['paper_notes', 'paper_corpus'])
    for (const row of rows[table] ?? []) {
      const page = Number(row.page),
        paperId = pdfs.get(row.paper_id)
      const quote = row.highlight_text || row.text || ''
      const hasPage = Number.isInteger(page) && page > 0
      const source: Source | undefined = paperId && hasPage ? { paperId, page, quote } : undefined
      if (!source) detached++
      const label = source
        ? ''
        : [titles.get(row.paper_id) || '原文未关联', hasPage ? '第 ' + page + ' 页' : '']
            .filter(Boolean)
            .join(' · ')
      const coords =
        row.highlight_positions && row.highlight_positions !== '[]' ? row.highlight_positions : ''
      const rects = coords && source ? rectangles(coords) : []
      if (source && rects.length) {
        source.rect = rects[0]
        const paper = seen.get(source.paperId)!
        rects.forEach((rect, i) => {
          ;(paper.annotations ??= []).push({
            id: key(table, row) + '-' + i,
            source: { ...source, rect },
            note: row.content || '',
          })
        })
      } else if (coords) annotations++
      note(
        table,
        row,
        joined(
          label,
          quote,
          row.content || row.note,
          coords && !rects.length ? '旧版批注坐标\n' + coords : '',
        ),
        source,
      )
    }
  if (annotations) issues.push(annotations + ' 条批注保留原坐标文本，请核对原页位置。')
  if (detached) issues.push(detached + ' 条摘录没有可定位的原文，保留为独立笔记。')
  const runs = new Map<string, string>()
  for (const row of rows.experiment_records ?? []) {
    runs.set(row.id, row.title)
    project.runs.push({
      id: key('run', row),
      name: row.title || '未命名实验',
      created: date(row),
      config: row.config || '',
      result: row.result || '',
      log: row.notes || '',
    })
  }
  for (const row of rows.experiment_snapshots ?? []) {
    project.runs.push({
      id: key('snapshot', row),
      name: [runs.get(row.experiment_id), '快照', row.title].filter(Boolean).join(' · '),
      created: date(row),
      config: row.config_snapshot || '',
      result: row.result_snapshot || '',
      log: row.notes_snapshot || '',
    })
  }
  const orphan = writing(project, rows)
  if (orphan) issues.push(orphan + ' 条历史版本、清单或审稿意见缺少所属记录，留在旧库。')
  if (counts.submissions) issues.push('投稿另建文稿，沿用历史版本，不推断送审时的引文关系。')
  if (counts.writing_drafts) issues.push('TeX、书目和附属文件清单按文本保存，图片资源留在旧库。')
  if (counts.experiment_attachments) issues.push(counts.experiment_attachments + ' 份实验附件留在旧库。')
  const mapped =
    project.papers.length +
    (project.candidates?.length ?? 0) +
    project.notes.length +
    project.runs.length +
    project.submissions.length +
    (counts.writing_drafts || 0)
  const source = edition === 'com.xiaoyan.desktop' ? '小妍独立版' : '小妍主版'
  return { project, issues, mapped, source }
}
