import { lazy, Suspense, useState } from 'react'
import { BookOpen, BookPlus, Download, ImagePlus, Paperclip } from 'lucide-react'
import { Dialog, TaskPanel, IconButton } from '../../shared/ui'
import type { Attachment, EditProject, Run, Project } from '../../shared/model'
import { libraryAction } from './attachmentLinks'
import { AttachmentRow } from './AttachmentRow'
import { useRunAttachments } from './useRunAttachments'
import './attachments.css'

const AttachmentPreview = lazy(() => import('./AttachmentPreview'))
type Props = {
  project: Project
  openPaper?: (id: string) => void
  run: Run
  edit?: EditProject
  insertImage?: (file: Attachment) => void
}
export function RunAttachments({ project, openPaper, run, edit, insertImage }: Props) {
  const [view, show] = useState<{ id: string; page: number }>()
  const a = useRunAttachments(project.id, run.id, edit)
  const files = run.attachments ?? []
  const current = files.find((f) => f.id === view?.id)
  if (!edit && !files.length) return null
  const locked = !!a.busy
  function libraryButton(file: Attachment, page?: number) {
    const action = libraryAction(project, file)
    if (!openPaper || !action || (!edit && action !== '打开文献')) return null
    const open = () => void a.library(file, action, openPaper, page)
    const Icon = action === '打开文献' ? BookOpen : BookPlus
    return page ? (
      <button className="btn primary" disabled={locked} onClick={open}>
        <Icon />
        {action}
      </button>
    ) : (
      <IconButton label={action + ' ' + file.name} disabled={locked} onClick={open}>
        <Icon />
      </IconButton>
    )
  }
  const { review } = a
  const issues = a.issues.length > 0 && (
    <div className="exp-attachment-errors scroller" role="alert">
      {a.issues.map((message, i) => (
        <div key={i}>{message}</div>
      ))}
    </div>
  )
  return (
    <section aria-label="实验附件" className="exp-attachments">
      <div className="row">
        <strong className="fill">附件{files.length > 0 ? ' · ' + files.length : ''}</strong>
        {files.length > 0 && <span className="muted">{run.status ?? '已记录'}</span>}
        {edit && (
          <>
            <input
              hidden
              ref={a.input}
              aria-label="选择实验附件"
              type="file"
              multiple
              accept=".png,.jpg,.jpeg,.pdf"
              onChange={(e) => {
                const files = Array.from(e.currentTarget.files ?? [])
                e.currentTarget.value = ''
                a.selected(files)
              }}
            />
            <button className="btn" disabled={locked} onClick={() => a.choose()} title="PNG、JPEG 或 PDF">
              <Paperclip />
              添加附件
            </button>
          </>
        )}
      </div>
      {!!files.length && (
        <div className="scroller exp-file-list">
          {files.map((file) => (
            <AttachmentRow
              key={file.id}
              file={file}
              disabled={locked}
              preview={() => {
                a.clearIssues()
                show({ id: file.id, page: 1 })
              }}
              insert={edit && insertImage}
              library={libraryButton(file)}
              save={() => void a.save(file)}
              replace={edit && (() => a.choose(file))}
              unlink={edit && (() => a.confirm({ original: file }))}
            />
          ))}
        </div>
      )}
      {a.busy && (
        <span className="muted" role="status">
          {a.busy}
        </span>
      )}
      {!current && issues}
      {current && view && (
        <TaskPanel title="附件预览" onClose={() => show(undefined)}>
          <div className="exp-file-preview stack">
            <div className="row">
              <strong className="fill cut" title={current.name}>
                {current.name}
              </strong>
              <span className="muted">{run.status ?? '已记录'}</span>
            </div>
            <Suspense fallback={<span role="status">正在打开附件…</span>}>
              <AttachmentPreview
                key={current.id}
                file={current}
                page={view.page}
                changePage={(page) => show({ ...view, page })}
              />
            </Suspense>
            {issues}
            <div className="actions">
              <button className="btn" disabled={locked} onClick={() => void a.save(current)}>
                <Download />
                另存附件
              </button>
              {libraryButton(current, view.page)}
              {current.kind === 'png' && edit && insertImage && (
                <button className="btn primary" disabled={locked} onClick={() => insertImage(current)}>
                  <ImagePlus />
                  插图入稿
                </button>
              )}
            </div>
          </div>
        </TaskPanel>
      )}
      {review && (
        <Dialog
          title={review.replacement ? '更换附件？' : '解除附件关联？'}
          onClose={() => a.confirm(undefined)}
        >
          <p className="exp-attachment-note">
            {review.replacement
              ? '将「' + review.original.name + '」更换为「' + review.replacement.name + '」。'
              : '从本次实验移除「' + review.original.name + '」。'}
            <span className="hint">已插入文稿或送审稿的插图不受影响。</span>
          </p>
          <div className="actions">
            <button className="btn" data-focus onClick={() => a.confirm(undefined)}>
              取消
            </button>
            <button className={review.replacement ? 'btn primary' : 'btn red'} onClick={a.apply}>
              {review.replacement ? '确认更换' : '确认解除'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
