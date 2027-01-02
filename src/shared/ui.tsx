import { type ReactNode, type Ref } from 'react'
import { BookOpen, ChevronRight, TriangleAlert } from 'lucide-react'
import type { Source, Project, Reference } from './model'
import { RecoverOriginal } from '../features/library/RecoverOriginal'

export function Logo({ inline = false }: { inline?: boolean }) {
  return (
    <svg className="vell" viewBox={inline ? '0 4.5 32 23' : '0 0 32 32'} fill="currentColor" aria-hidden>
      <path d="M1.5 4.5H10L20 27.5H11.5ZM22 4.5H30.5L21.3 25.5L17.1 15.8Z" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="wordmark" role="img" aria-label="Vell">
      <Logo inline />
      ell
    </span>
  )
}

export { IconButton } from './IconButton'
export { Dialog, TaskPanel, CancelEdit } from './Dialog'

export function HelpDetails({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="help-details">
      <summary>
        <ChevronRight aria-hidden />
        {summary}
      </summary>
      <div className="hint">{children}</div>
    </details>
  )
}

export function WarningNote({
  title,
  children,
  id,
}: {
  title: ReactNode
  children?: ReactNode
  id?: string
}) {
  return (
    <p className="warning-note" id={id}>
      <TriangleAlert aria-hidden />
      <span className="hint hint-parts">
        <strong>{title}</strong>
        {children}
      </span>
    </p>
  )
}

export function Cite({
  project,
  title: suppliedTitle,
  buttonRef,
  order,
  source,
  reference,
  onOpen,
}: {
  project: Project
  buttonRef?: Ref<HTMLButtonElement>
  title?: string
  order?: number
  source: Source
  reference?: Reference
  onOpen: (s: Source) => void
}) {
  const title = suppliedTitle ?? reference?.title
  const paper = project.papers.find((f) => f.id === source.paperId)
  const removed = !paper && project.removedPapers?.find((item) => item.paper.id === source.paperId)?.paper
  if (!paper && !removed) {
    if (!/^[a-f0-9]{64}$/.test(source.paperId))
      return (
        <span className="muted">
          {title || '原文'} · 第 {source.page} 页 · 原文缺失
        </span>
      )
    return (
      <RecoverOriginal
        project={project}
        source={source}
        reference={reference}
        title={title}
        order={order}
        citation
      />
    )
  }
  return (
    <button
      ref={buttonRef}
      type="button"
      className="cite"
      title={source.quote}
      onClick={() => onOpen(source)}
    >
      <BookOpen />
      <span className="cut">
        {order && '[' + order + '] '}
        {removed ? '已移除 · ' + (title || removed.title) : title || paper?.title || '缺少文献'}
      </span>{' '}
      · 第 {source.page} 页
    </button>
  )
}
export function Title({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="pagehead row">
      <h1 className="fill">{children}</h1>
      {actions && (
        <div
          className="page-actions row"
          role="group"
          aria-label={typeof children === 'string' ? children + '操作' : '页面操作'}
        >
          {actions}
        </div>
      )}
    </div>
  )
}
