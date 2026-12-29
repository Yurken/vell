import { useSubmission, type SubmissionProps } from './useSubmission'
import { SubmissionBoard } from './SubmissionBoard'
import { Preparation } from './Preparation'
import { VenueDirectory } from '../venues/LazyDirectory'
import { FilePenLine, History, Pencil, Plus } from 'lucide-react'
import { IconButton, Title } from '../../shared/ui'
import { ReviewPanel } from './ReviewPanel'
import { SubmissionDialog, SubmittedCopy } from './SubmissionDialogs'
import { Checklist, RoundDialog } from './RoundControls'
import './submission.css'

export function Submission(props: SubmissionProps) {
  return <ProjectSubmission key={props.project.id} {...props} />
}
function ProjectSubmission(props: SubmissionProps) {
  const { project, edit, go, openSource, prepare, pick, start } = props
  const {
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
  } = useSubmission(props)
  return (
    <div className="page sub-page">
      <Title
        actions={
          <div className="row wrap">
            {entry && (
              <button className="ghost" onClick={() => setDialog('board')}>
                看板
              </button>
            )}
            <button className="ghost" onClick={() => setDialog('directory')}>
              刊会目录
            </button>
            <button className="btn primary" onClick={() => setDialog('new')}>
              <Plus />
              新建投稿
            </button>
          </div>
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
              <button className="btn" onClick={() => setDialog('materials')}>
                投稿材料
              </button>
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
      {dialog === 'board' && (
        <SubmissionBoard
          project={project}
          close={close}
          select={(id) => {
            close()
            select(id)
          }}
        />
      )}
      {dialog === 'directory' && (
        <VenueDirectory
          project={project}
          edit={edit}
          handoff={{
            origin: 'submission',
            open(hit) {
              close()
              pick(hit)
            },
          }}
          onClose={close}
          choose={(v) => {
            selectVenue(v)
            setDialog('new')
          }}
        />
      )}
      {entry && (dialog === 'materials' || start?.submissionField) && (
        <Preparation
          key={entry.id + (start?.submissionField ?? '')}
          project={project}
          entry={entry}
          draft={draft}
          edit={edit}
          initial={start?.submissionField}
          close={() => {
            props.checks.clear()
            close()
          }}
          trail={props.checks}
          ask={ask}
        />
      )}
      {(dialog === 'new' || dialog === 'edit' || start?.venue) && (
        <SubmissionDialog
          edit={edit}
          selection={selection ?? start?.venue}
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
          blockId={external ? props.submittedBlockId : undefined}
          openSource={(source) => {
            close()
            openSource(source)
          }}
          onClose={close}
        />
      )}
      {(dialog === 'transfer' || dialog === 'revise') && entry && !locked && (
        <RoundDialog
          project={project}
          edit={edit}
          entry={entry}
          transfer={dialog === 'transfer'}
          submit={startRound}
          onClose={close}
        />
      )}
    </div>
  )
}
