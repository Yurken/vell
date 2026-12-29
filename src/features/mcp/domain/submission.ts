import { uid, type Project, type Submission } from '../../../shared/model'
import { emptyMaterials } from '../../submission/materials'
import { advance, archived, checklist } from '../../submission/revisions'
import { canResolve } from '../../submission/reviewState'
import { saveSubmittedCopy, statuses, updateComment, type Comment } from '../../submission/shared'
import { saveVenue } from '../../venues/shared'
import { check, date, find, id, option, optionalText, text, tool, yesNo } from './fields'

function current(p: Project, submissionId: string) {
  const entry = find(p.submissions, submissionId, '投稿记录')
  check(!archived(p, submissionId), '已归档轮次不能修改')
  return entry
}
export const submissionTools = [
  tool(
    'save_venue',
    '新建刊会或传 venueId 修改已有刊会，网址须为公开 HTTPS 地址。',
    {
      venueId: id,
      name: text(500),
      kind: option('journal', 'conference'),
      deadline: date,
      url: text(2048, true),
      followed: yesNo,
      note: optionalText,
    },
    [],
    (p, { venueId, ...fields }) => {
      const old = venueId ? find(p.venues, venueId, '刊会') : undefined
      const result = saveVenue(p, { id: '', name: '', ...old, ...fields }, old)
      check(result.venue, result.error || '无法保存刊会')
      return { venueId: result.venue.id }
    },
  ),
  tool(
    'save_submission',
    '新增本地投稿记录需 venue 和 draftId。传 submissionId 可更新状态、期限、摘要、投稿信或预审意见，不向外部投稿。',
    {
      submissionId: id,
      venue: text(512),
      draftId: id,
      status: option(...statuses),
      deadline: date,
      abstract: optionalText,
      letter: optionalText,
      review: optionalText,
    },
    [],
    (p, a) => {
      const old = a.submissionId ? current(p, a.submissionId) : undefined
      const draftId = a.draftId ?? old?.draftId
      const venue = a.venue?.trim() ?? old?.venue
      check(venue && draftId, '请指定投稿刊会与文稿')
      find(p.drafts, draftId, '投稿文稿')
      check(
        !old || old.draftId === draftId || (!old.snapshot && !old.comments.length),
        '已关联审稿意见或送审版本，不能更换文稿',
      )
      const entry: Submission = old ?? {
        id: uid(),
        draftId,
        venue,
        comments: [],
        status: '准备中',
        deadline: '',
        round: 1,
      }
      if (venue !== entry.venue) delete entry.venueUrl
      Object.assign(entry, {
        venue,
        draftId,
        deadline: a.deadline ?? entry.deadline,
        status: a.status ?? entry.status,
      })
      for (const key of ['abstract', 'letter', 'review'] as const) {
        if (a[key] !== undefined) (entry.materials ??= emptyMaterials())[key] = a[key]
      }
      if (!old) p.submissions.unshift(entry)
      return { submissionId: entry.id, draftId }
    },
  ),
  tool(
    'set_submission_check',
    '勾选或取消投稿清单项目。',
    { submissionId: id, checkId: id, done: yesNo },
    ['submissionId', 'checkId', 'done'],
    (p, a) => {
      const entry = current(p, a.submissionId)
      const rows = checklist(entry)
      find(rows, a.checkId, '投稿检查项').done = a.done
      entry.checklist = rows
      return { submissionId: entry.id, checkId: a.checkId, done: a.done }
    },
  ),
  tool(
    'freeze_submission',
    '保留本轮送审稿和投稿材料副本，不能覆盖已有副本。',
    { submissionId: id },
    ['submissionId'],
    (p, a) => {
      const entry = current(p, a.submissionId)
      const draft = find(p.drafts, entry.draftId, '投稿文稿')
      check(saveSubmittedCopy(entry, draft, p), '已存在送审副本或文稿为空')
      return { submissionId: entry.id, snapshotId: entry.snapshot!.id }
    },
  ),
  tool(
    'advance_submission',
    '从已冻结的投稿开始新一轮返修，默认带入未解决意见。提供新 venue 表示转投。',
    {
      submissionId: id,
      venue: text(512),
      carry: yesNo,
      deadline: date,
    },
    ['submissionId'],
    (p, a) => {
      const entry = current(p, a.submissionId)
      const active = p.review
      check(
        advance(p, entry.id, {
          transfer: !!a.venue,
          venue: a.venue ?? entry.venue,
          carry: a.carry ?? true,
          deadline: a.deadline ?? '',
        }),
        '请先保留送审稿，转投需指定其他刊会',
      )
      p.review = active
      return { submissionId: p.submissions[0].id, previousId: entry.id }
    },
  ),
  tool(
    'save_review',
    '记录审稿意见，传 commentId 可修订意见或回复。可关联文稿段落和实验，resolved 需有效回复及证据。',
    {
      submissionId: id,
      commentId: id,
      text: text(),
      reply: optionalText,
      resolved: yesNo,
      blockId: id,
      runId: id,
      expectedReply: optionalText,
    },
    ['submissionId'],
    (p, { submissionId, commentId, resolved, expectedReply, ...fields }) => {
      const entry = current(p, submissionId)
      const old = commentId ? find(entry.comments, commentId, '审稿意见') : undefined
      check(old || fields.text, '请填写审稿意见')
      check(expectedReply === undefined || expectedReply === old?.reply, '回复内容已变化，请重新读取')
      if (fields.blockId) find(find(p.drafts, entry.draftId, '投稿文稿').blocks, fields.blockId, '正文段落')
      if (fields.runId) find(p.runs, fields.runId, '实验')
      const row: Comment = old ? { ...old } : { id: uid(), text: '', reply: '', resolved: false }
      updateComment(row, fields)
      if (resolved !== undefined) {
        check(!resolved || canResolve(p, entry, row), '请补充回复并核对关联证据')
        updateComment(row, { resolved })
      }
      if (old) entry.comments[entry.comments.indexOf(old)] = row
      else entry.comments.push(row)
      return { submissionId, commentId: row.id, resolved: row.resolved }
    },
  ),
]
