import { useState } from 'react'
import type { CheckControls } from '../workspace/useCheckTrail'
import type { Venue } from '../venues/types'
import type { Hit } from '../workspace/shared'
import {
  uid,
  type EditProject,
  type Go,
  type Project,
  type Run,
  type Source,
  type Prepare,
  type Submission as Entry,
} from '../../shared/model'
import { saveSubmittedCopy } from './shared'
import { advance, archived, submissionRequest, type NextRound } from './revisions'

export type SubmissionProps = {
  checks: CheckControls
  project: Project
  edit: EditProject
  go: Go
  onInsertRun: (run: Run) => void
  openSource: (source: Source) => void
  notify: (text: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
  start?: Pick<Hit, 'venue' | 'submissionField' | 'checkItemId'>
  clearStart: () => void
  submitted?: string
  submittedBlockId?: string
  closeSubmitted: () => void
}

export function useSubmission({
  project,
  edit,
  notify,
  prepare,
  submitted,
  closeSubmitted,
  start,
  clearStart,
}: SubmissionProps) {
  const [dialog, setDialog] = useState<
    'new' | 'edit' | 'copy' | 'transfer' | 'revise' | 'board' | 'directory' | 'materials'
  >()
  const [selection, selectVenue] = useState<Venue>()
  const entry =
    project.submissions.find((s) => s.id === project.review?.submissionId) ?? project.submissions[0]
  const draft = project.drafts.find((d) => d.id === entry?.draftId)
  const locked = !!entry && archived(project, entry.id)
  const previous = project.submissions.find((s) => s.id === entry?.previousId)
  const next = entry && project.submissions.find((s) => s.previousId === entry.id)
  const external = !!submitted && submitted === entry?.id
  const close = () => {
    if (external) closeSubmitted()
    if (start) clearStart()
    selectVenue(undefined)
    setDialog(undefined)
  }
  const select = (submissionId: string) =>
    edit((p) => {
      p.review = { submissionId }
    })

  function save(fields: Pick<Entry, 'venueUrl' | 'venue' | 'deadline' | 'draftId' | 'status'>) {
    if (dialog === 'edit') {
      edit((p) => {
        const target = p.submissions.find((s) => s.id === entry.id)
        if (target && !archived(p, target.id)) Object.assign(target, fields)
      })
    } else {
      const id = uid()
      edit((p) => {
        p.submissions.unshift({ ...fields, id, comments: [], round: 1 })
        p.review = { submissionId: id }
      })
    }
    close()
  }
  function freeze() {
    if (!draft?.blocks.some((b) => b.text.trim())) return notify('文稿为空，先写入正文再保存送审稿。')
    edit((p) => {
      const copy = p.submissions.find((s) => s.id === entry.id)
      const source = p.drafts.find((d) => d.id === copy?.draftId)
      if (copy && source && !archived(p, copy.id)) saveSubmittedCopy(copy, source, p)
    })
    setDialog('copy')
  }
  function startRound(options: NextRound) {
    edit((p) => {
      if (!advance(p, entry.id, options)) notify('投稿状态有变化，请重新选择送审稿。')
    })
    close()
  }
  function ask(letter: boolean | 'abstract') {
    if (!draft?.blocks.some((b) => b.text.trim())) return notify('当前文稿还没有正文')
    prepare(submissionRequest(draft, entry, letter))
  }

  return {
    dialog,
    setDialog,
    selection,
    selectVenue,
    entry,
    draft,
    locked,
    previous,
    next,
    external,
    close,
    select,
    save,
    freeze,
    startRound,
    ask,
  }
}
