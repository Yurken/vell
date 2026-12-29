import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './IconButton'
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

export function Dialog({ title, header, children, onClose, draft, baseline, compact, actions }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useRef(false)
  const { confirm, dismiss, resume, lastField } = useDialogDraft(draft, baseline, onClose)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    d.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => d.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className={compact ? 'compact-dialog' : undefined}
      aria-label={title}
      onFocusCapture={(e) => {
        const field = e.target
        if (
          field.closest('dialog') === e.currentTarget &&
          field.matches('input,textarea,select,[contenteditable="true"]')
        )
          lastField.current = field
      }}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        dismiss()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) dismiss()
        }
      }}
      onPointerDown={(e) => {
        backdrop.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdrop.current) dismiss()
      }}
    >
      <div className="modal">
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
    </dialog>
  )
}
