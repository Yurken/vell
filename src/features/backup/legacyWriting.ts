import { newBlock, newDraft, type Draft, type Project, type Submission } from '../../shared/model'
import { date, key, type Legacy, type Row } from './legacyShared'
import { importReviewHistory } from './legacyRounds'
import { createPaper } from '../workspace/shared'
import type { LegacyPapers } from './legacyBibliography'
import { legacyBody } from './legacyTex'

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

export function importWriting(
  project: Project,
  rows: Legacy['rows'],
  issues: string[],
  library: LegacyPapers,
) {
  const drafts = new Map<string, Draft>()
  const files = new Set(project.papers.map((p) => p.id))
  let sections = 0,
    links = 0,
    unresolved = 0,
    shared = 0,
    originals = 0
  let orphan = 0
  for (const row of rows.writing_drafts ?? []) {
    const draft = newDraft(row.project_name || '未命名文稿')
    draft.id = key('draft', row)
    draft.modified = date(row)
    const body = legacyBody(row, library)
    if (body) {
      sections += body.sections
      links += body.links
      unresolved += body.unresolved
      // The original source, bibliography and companion files remain recoverable together.
      draft.versions.push({
        id: key('tex-original', row),
        created: draft.modified,
        title: draft.title,
        label: '小妍原稿 · TeX',
        blocks: blocks(row),
      })
      draft.blocks = body.blocks
      if (row.notes) draft.memo = row.notes
      if (body.refs.length) draft.frozenPapers = body.refs
      for (const ref of body.refs) {
        if (files.has(ref.id)) continue
        const other = library.files.get(ref.id)
        if (!other) continue
        // Share the verified PDF, never a different topic's reading notes or annotations.
        const file = createPaper(ref.id, other.pdfName, Number(other.pdfSize))
        project.papers.push({ ...file, ...ref, added: date(other) })
        files.add(ref.id)
        shared++
      }
    } else {
      draft.blocks = blocks(row)
      if (row.main_tex?.trim()) originals++
    }
    drafts.set(row.id, draft)
  }
  if (sections || links) issues.push('已识别 ' + sections + ' 个章节、' + links + ' 处书目引用，未推定页码。')
  if (unresolved) issues.push(unresolved + ' 处引用未能唯一匹配已导入的 PDF，保留原引用命令。')
  if (originals) issues.push(originals + ' 篇文稿未拆分，保留原始文本。')
  if (shared) issues.push(shared + ' 篇引用文献跨主题共用原件，批注保留在原主题。')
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
  orphan += importReviewHistory(submissions, rows, issues)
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
