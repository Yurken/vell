import { ToolbarIcon } from '../../shared/ToolbarButton'
import { lazy, Suspense } from 'react'
import { useSubmission, type SubmissionProps } from './useSubmission'
import { BookOpenText, Columns3, FilePenLine, FolderOpen, History, Pencil, Plus } from 'lucide-react'
import { Title } from '../../shared/ui'
import { ReviewPanel } from './ReviewPanel'
import { Checklist } from './RoundControls'
import './submission.css'

const SubmissionOverlays = lazy(() => import('./SubmissionOverlays'))

export function Submission(props: SubmissionProps) {
  return <ProjectSubmission key={props.project.id} {...props} />
}
function ProjectSubmission(props: SubmissionProps) {
  const { project, edit, go, openSource, prepare, pick, start } = props
  const state = useSubmission(props)
  const { dialog, setDialog, entry, draft, locked, previous, next, external, select, freeze, ask } = state
  return (
    <div className="page sub-page">
      <Title
        actions={
          <>
            {entry && (
              <ToolbarIcon label="看板" onClick={() => setDialog('board')}>
                <Columns3 />
              </ToolbarIcon>
            )}
            <ToolbarIcon label="刊会目录" onClick={() => setDialog('directory')}>
              <BookOpenText />
            </ToolbarIcon>
            <ToolbarIcon label="新建投稿" onClick={() => setDialog('new')}>
              <Plus />
            </ToolbarIcon>
          </>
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
              <ToolbarIcon label="编辑投稿" onClick={() => setDialog('edit')}>
                <Pencil />
              </ToolbarIcon>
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
            <div className="row page-actions">
              {draft && !locked && (
                <ToolbarIcon
                  label="打开文稿"
                  onClick={() =>
                    pick({ tab: 'write', draftId: draft.id, title: draft.title, category: '文稿' })
                  }
                >
                  <FilePenLine />
                </ToolbarIcon>
              )}
              <ToolbarIcon label="投稿材料" onClick={() => setDialog('materials')}>
                <FolderOpen />
              </ToolbarIcon>
              {entry.snapshot ? (
                <ToolbarIcon label="查看送审稿" onClick={() => setDialog('copy')}>
                  <History />
                </ToolbarIcon>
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
          <Checklist
            key={'checks-' + entry.id}
            entry={entry}
            edit={edit}
            locked={locked}
            focusId={start?.checkItemId}
            clearFocus={props.clearStart}
          />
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
      {(dialog || external || start?.submissionField || start?.venue) && (
        <Suspense fallback={null}>
          <SubmissionOverlays props={props} state={state} />
        </Suspense>
      )}
    </div>
  )
}
