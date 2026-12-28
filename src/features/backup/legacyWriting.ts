import { newBlock, newDraft, type Draft, type Project, type Submission } from '../../shared/model'
import { date, joined, key, type Legacy, type Row } from './legacyShared'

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

export function importWriting(project: Project, rows: Legacy['rows']) {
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
