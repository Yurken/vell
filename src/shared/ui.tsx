import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { X, BookOpen } from 'lucide-react'
import type { Source, Project } from './model'

export function Logo() {
  return (
    <svg className="vell" viewBox="0 0 32 32" fill="currentColor" aria-hidden>
      <path d="M1.5 4.5H10L20 27.5H11.5ZM22 4.5H30.5L21.3 25.5L17.1 15.8Z" />
    </svg>
  )
}
export function IconButton({
  label,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" title={label} aria-label={label} className={'icon ' + className} {...props} />
}
export function Dialog({
  title,
  children,
  onClose,
}: {
  title: string
  children: ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    d.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal">
        <div className="row">
          <h2 className="fill">{title}</h2>
          <IconButton label="关闭" onClick={onClose}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Cite({
  project,
  title,
  source,
  onOpen,
}: {
  project: Project
  title?: string
  source: Source
  onOpen: (s: Source) => void
}) {
  const paper = project.papers.find((f) => f.id === source.paperId)
  const removed = !paper && project.removedPapers?.find((item) => item.paper.id === source.paperId)?.paper
  return (
    <button
      type="button"
      className="cite"
      title={source.quote}
      disabled={!paper && !removed}
      onClick={() => onOpen(source)}
    >
      <BookOpen />
      <span className="cut">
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
      {actions}
    </div>
  )
}
