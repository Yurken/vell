import { useState } from 'react'
import { FilePenLine, History, Pencil, Plus } from 'lucide-react'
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
import { IconButton, Title } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { ReviewPanel } from './ReviewPanel'
import { SubmissionDialog, SubmittedCopy } from './SubmissionDialogs'
import { Checklist, RoundDialog } from './RoundControls'
import { saveSubmittedCopy } from './shared'
import { advance, archived, submissionRequest, type NextRound } from './revisions'
import './submission.css'

type Props = {
  project: Project
  edit: EditProject
  go: Go
  onInsertRun: (run: Run) => void
  openSource: (source: Source) => void
  notify: (text: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
  submitted?: string
  closeSubmitted: () => void
}

export function Submission(props: Props) {
  return <ProjectSubmission key={props.project.id} {...props} />
}

function ProjectSubmission({
  project,
  edit,
  go,
  openSource,
  notify,
  prepare,
  pick,
  submitted,
  closeSubmitted,
}: Props) {
  const [dialog, setDialog] = useState<'new' | 'edit' | 'copy' | 'transfer' | 'revise'>()
  const entry =
    project.submissions.find((s) => s.id === project.review?.submissionId) ?? project.submissions[0]
  const draft = project.drafts.find((d) => d.id === entry?.draftId)
  const locked = !!entry && archived(project, entry.id)
  const previous = project.submissions.find((s) => s.id === entry?.previousId)
  const next = entry && project.submissions.find((s) => s.previousId === entry.id)
  const external = !!submitted && submitted === entry?.id
  const close = () => {
    if (external) closeSubmitted()
    setDialog(undefined)
  }
  const select = (submissionId: string) =>
    edit((p) => {
      p.review = { submissionId }
    })

  function save(fields: Pick<Entry, 'venue' | 'deadline' | 'draftId' | 'status'>) {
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
  function ask(letter: boolean) {
    if (!draft?.blocks.some((b) => b.text.trim())) return notify('当前文稿还没有正文')
    prepare(submissionRequest(draft, entry, letter))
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
              onChange={(e) => select(e.target.value)}
            >
              {project.submissions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.venue} · 第 {s.round ?? 1} 轮 · {s.status}
                </option>
              ))}
            </select>
            {!locked && (
              <IconButton label="编辑投稿" onClick={() => setDialog('edit')}>
                <Pencil />
              </IconButton>
            )}
          </div>
          <div className="row wrap sub-deadline">
            {entry.deadline && <span className="muted">截止日期 {entry.deadline}</span>}
            {locked && <span className="muted">已归档 · 只读</span>}
            {previous && (
              <button className="link" onClick={() => select(previous.id)}>
                {entry.round === 1 ? '转投前记录' : '上一轮'}
              </button>
            )}
            {next && (
              <button className="link" onClick={() => select(next.id)}>
                {next.round === 1 ? '转投记录' : '下一轮'}
              </button>
            )}
          </div>
          <div className="row sub-draft">
            <strong className="fill">{(entry.snapshot ?? draft)?.title || '未命名文稿'}</strong>
            <div className="row wrap">
              {draft && !locked && (
                <button
                  className="btn"
                  onClick={() =>
                    pick({ tab: 'write', draftId: draft.id, title: draft.title, category: '文稿' })
                  }
                >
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
                draft &&
                !locked && (
                  <button className="btn" onClick={freeze}>
                    保存送审稿
                  </button>
                )
              )}
            </div>
          </div>
          {!locked && draft && (
            <div className="row wrap sub-tools">
              <button className="ghost" onClick={() => ask(false)}>
                文稿预审
              </button>
              <button className="ghost" onClick={() => ask(true)}>
                起草投稿信
              </button>
              {entry.snapshot && (
                <>
                  <div className="fill" />
                  <button className="ghost" onClick={() => setDialog('revise')}>
                    新建返修轮次
                  </button>
                  <button className="ghost" onClick={() => setDialog('transfer')}>
                    转投
                  </button>
                </>
              )}
            </div>
          )}
          <Checklist key={'checks-' + entry.id} entry={entry} edit={edit} locked={locked} />
          <ReviewPanel
            key={entry.id}
            submission={entry}
            project={project}
            edit={edit}
            openSource={openSource}
            experiments={() => go('experiments')}
            prepare={prepare}
            pick={pick}
            locked={locked}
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
      {(dialog === 'copy' || external) && entry?.snapshot && (
        <SubmittedCopy
          project={project}
          key={entry.id}
          entry={entry}
          edit={edit}
          locked={locked}
          copy={entry.snapshot}
          openSource={(source) => {
            close()
            openSource(source)
          }}
          onClose={close}
        />
      )}
      {(dialog === 'transfer' || dialog === 'revise') && entry && !locked && (
        <RoundDialog entry={entry} transfer={dialog === 'transfer'} submit={startRound} onClose={close} />
      )}
    </div>
  )
}
