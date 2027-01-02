import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './IconButton'
import { useLatest } from './useLatest'
import { registerTask } from './taskFocus'
import { TaskLocation } from './TaskArea'
import { useDialogDraft } from './useDialogDraft'

const Dismiss = createContext<(() => void) | undefined>(undefined)
export function CancelEdit() {
  const cancel = useContext(Dismiss)
  return (
    <button className="btn" type="button" onClick={cancel}>
      取消
    </button>
  )
}

type Props = {
  title: string
  header?: ReactNode
  children: ReactNode
  onClose: () => void
  draft?: unknown
  actions?: ReactNode
  baseline?: unknown
  compact?: boolean
}

type TaskProps = Props & { placement?: 'top' | 'wide' | 'inline' }

// Reserve the native top layer for consent, loss of data and exclusive playback.
export function Dialog(props: Props) {
  return <Surface {...props} modal />
}

export function TaskPanel(props: TaskProps) {
  const content = <Surface {...props} />
  return props.placement === 'inline' ? content : <TaskLocation>{content}</TaskLocation>
}

function Surface({
  title,
  header,
  children,
  onClose,
  draft,
  baseline,
  compact,
  actions,
  placement,
  modal,
}: TaskProps & { modal?: boolean }) {
  const body = useRef<HTMLDivElement>(null)
  const backdrop = useRef(false)
  const { confirm, dismiss, resume, lastField } = useDialogDraft(draft, baseline, onClose)
  const close = useLatest(dismiss)
  useLayoutEffect(() => {
    const root = body.current!.parentElement!
    const doc = root.ownerDocument
    const previous = doc.activeElement
    const unregister = !modal && registerTask(root, () => close.current())
    if (modal) (root as HTMLDialogElement).showModal()
    const field = root.querySelector<HTMLElement>('[data-focus]')
    if (field || !modal) (field ?? root).focus({ preventScroll: true })
    return () => {
      if (unregister) unregister()
      if (modal) (root as HTMLDialogElement).close()
      else if (previous && 'focus' in previous && root.contains(doc.activeElement)) {
        queueMicrotask(() => {
          if (previous.isConnected && doc.activeElement === doc.body)
            (previous as HTMLElement).focus({ preventScroll: true })
        })
      }
    }
  }, [modal, close])

  const events = {
    'aria-label': title,
    onFocusCapture(e: React.FocusEvent<HTMLElement>) {
      const field = e.target
      if (
        field.closest('dialog, .task-panel') === e.currentTarget &&
        field.matches('input,textarea,select,[contenteditable="true"]')
      )
        lastField.current = field
    },
    onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) dismiss()
      }
    },
  }

  const content = (
    <>
      <div ref={body} className={modal ? 'modal' : 'task-body'}>
        <div className="row modal-head">
          {header ?? <h2 className="fill">{title}</h2>}
          {actions}
          <IconButton label="关闭" onClick={dismiss}>
            <X />
          </IconButton>
        </div>
        <Dismiss.Provider value={dismiss}>{children}</Dismiss.Provider>
      </div>
      {confirm && (
        <Dialog compact title="放弃未保存的更改？" onClose={resume}>
          <div className="actions">
            <button className="btn" type="button" onClick={onClose}>
              放弃更改
            </button>
            <button className="btn primary" type="button" data-focus onClick={resume}>
              继续编辑
            </button>
          </div>
        </Dialog>
      )}
    </>
  )

  if (!modal)
    return (
      <section
        {...events}
        className="task-panel"
        data-placement={placement}
        role={placement === 'inline' ? 'region' : 'dialog'}
        aria-modal={placement === 'inline' ? undefined : false}
        tabIndex={-1}
      >
        {content}
      </section>
    )

  return (
    <dialog
      {...events}
      className={compact ? 'compact-dialog' : undefined}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        dismiss()
      }}
      onPointerDown={(e) => {
        backdrop.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdrop.current) dismiss()
      }}
    >
      {content}
    </dialog>
  )
}
