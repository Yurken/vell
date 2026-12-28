import { useState } from 'react'
import { FilePenLine, History, Pencil, Plus } from 'lucide-react'
import {
  uid,
  type EditProject,
  type Go,
  type Project,
  type Run,
  type Source,
  type Submission as Entry,
} from '../../shared/model'
import { IconButton, Title } from '../../shared/ui'
import { ReviewPanel } from './ReviewPanel'
import { SubmissionDialog, SubmittedCopy } from './SubmissionDialogs'
import { saveSubmittedCopy } from './shared'
import './submission.css'

type Props = {
  project: Project
  edit: EditProject
  go: Go
  onInsertRun: (run: Run) => void
  openSource: (source: Source) => void
  notify: (text: string) => void
}

export function Submission(props: Props) {
  return <ProjectSubmission key={props.project.id} {...props} />
}

function ProjectSubmission({ project, edit, go, openSource, notify }: Props) {
  const [dialog, setDialog] = useState<'new' | 'edit' | 'copy'>()
  const entry =
    project.submissions.find((s) => s.id === project.review?.submissionId) ?? project.submissions[0]
  const draft = project.drafts.find((d) => d.id === entry?.draftId)
  const close = () => setDialog(undefined)

  function save(fields: Pick<Entry, 'venue' | 'deadline' | 'draftId' | 'status'>) {
    if (dialog === 'edit') {
      edit((p) => {
        const target = p.submissions.find((s) => s.id === entry.id)
        if (target) Object.assign(target, fields)
      })
    } else {
      const id = uid()
      edit((p) => {
        p.submissions.unshift({ ...fields, id, comments: [] })
        p.review = { submissionId: id }
      })
    }
    close()
  }
  function freeze() {
    if (!draft?.blocks.some((b) => b.text.trim())) {
      notify('文稿为空，先写入正文再保存送审稿。')
      return
    }
    edit((p) => {
      const copy = p.submissions.find((s) => s.id === entry.id)
      const source = p.drafts.find((d) => d.id === copy?.draftId)
      if (copy && source) saveSubmittedCopy(copy, source, p)
    })
    setDialog('copy')
  }
  function openDraft() {
    if (!draft) return
    edit((p) => {
      p.draftId = draft.id
    })
    go('write')
  }

  return (
    <div className="page sub-page">
      <Title
        actions={
          <button className="btn primary" onClick={() => setDialog('new')}>
            <Plus />
            新建投稿
          </button>
        }
      >
        投稿
      </Title>
      {entry ? (
        <>
          <div className="row sub-entry">
            <select
              aria-label="选择投稿"
              className="field fill"
              value={entry.id}
              onChange={(e) =>
                edit((p) => {
                  p.review = { submissionId: e.target.value }
                })
              }
            >
              {project.submissions.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {s.venue} · {s.status} · #{project.submissions.length - i}
                </option>
              ))}
            </select>
            <IconButton label="编辑投稿" onClick={() => setDialog('edit')}>
              <Pencil />
            </IconButton>
          </div>
          {entry.deadline && <div className="muted sub-deadline">截止日期 {entry.deadline}</div>}
          <div className="row sub-draft">
            <strong className="fill">{(entry.snapshot ?? draft)?.title || '未命名文稿'}</strong>
            <div className="row">
              {draft && (
                <button className="btn" onClick={openDraft}>
                  <FilePenLine />
                  打开文稿
                </button>
              )}
              {entry.snapshot ? (
                <button className="btn" onClick={() => setDialog('copy')}>
                  <History />
                  查看送审稿
                </button>
              ) : (
                draft && (
                  <button className="btn" onClick={freeze}>
                    保存送审稿
                  </button>
                )
              )}
            </div>
          </div>
          <ReviewPanel
            key={entry.id}
            submission={entry}
            project={project}
            edit={edit}
            openSource={openSource}
            experiments={() => go('experiments')}
          />
        </>
      ) : (
        <div className="empty">暂无投稿记录。</div>
      )}
      {(dialog === 'new' || dialog === 'edit') && (
        <SubmissionDialog
          project={project}
          initial={dialog === 'edit' ? entry : undefined}
          onClose={close}
          onSave={save}
        />
      )}
      {dialog === 'copy' && entry?.snapshot && (
        <SubmittedCopy project={project} copy={entry.snapshot} openSource={openSource} onClose={close} />
      )}
    </div>
  )
}
