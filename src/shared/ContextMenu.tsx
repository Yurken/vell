import type { LucideIcon } from 'lucide-react'
import { Check } from 'lucide-react'
import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import './selectMenu.css'
import './contextMenu.css'

export type MenuAnchor = {
  id: string
  row: HTMLElement | SVGElement
  x: number
  y: number
  dropdown?: boolean
}
export type OpenMenu = (anchor: MenuAnchor) => void

// Keyboard invocation should return focus to the same control, including a row's checkbox.
export function menuEvents(id: string, open: OpenMenu) {
  function trigger(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) {
    const row = event.currentTarget
    return (
      (event.target as Element).closest<HTMLElement>('button, input, summary') ??
      row.querySelector<HTMLElement>('input, button') ??
      row
    )
  }
  return {
    onContextMenu(event: MouseEvent<HTMLElement>) {
      event.preventDefault()
      open({ id, row: trigger(event), x: event.clientX, y: event.clientY })
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
      event.preventDefault()
      const row = trigger(event)
      const bounds = row.getBoundingClientRect()
      open({ id, row, x: bounds.left + 12, y: bounds.bottom })
    },
  }
}

type Action = {
  label: string
  icon: LucideIcon
  detail?: string
  danger?: boolean
  disabled?: boolean
  checked?: boolean
  onSelect: () => void
}
type Props = {
  anchor: MenuAnchor
  label: string
  items: (Action | 'separator' | false | undefined)[]
  close: () => void
}

export function ContextMenu({ anchor, label, items, close }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = menu.current!
    const { x, y, dropdown } = anchor
    const origin = anchor.row.getBoundingClientRect()
    const left =
      x + el.offsetWidth + 8 > innerWidth
        ? Math.min((dropdown ? origin.right : x) - el.offsetWidth, innerWidth - el.offsetWidth - 8)
        : x
    const top =
      dropdown && y + el.offsetHeight + 8 > innerHeight && origin.top > innerHeight - y
        ? origin.top - el.offsetHeight - 4
        : y
    el.style.left = Math.max(8, left) + 'px'
    el.style.top = Math.max(8, Math.min(top, innerHeight - el.offsetHeight - 8)) + 'px'
    const active = el.querySelector<HTMLButtonElement>('button:enabled[aria-checked="true"]')
    const first = active ?? el.querySelector<HTMLButtonElement>('button:enabled')
    first?.focus({ preventScroll: true })
    const controller = new AbortController()
    const capture = { capture: true, signal: controller.signal }
    const outside = (event: Event) => {
      if (event.target instanceof Node && el.contains(event.target)) return
      if (dropdown && event.target instanceof Node && anchor.row.contains(event.target)) return
      // A scroll queued while revealing the row can arrive after the menu opens.
      if (event.type === 'scroll') {
        const current = anchor.row.getBoundingClientRect()
        if (current.top === origin.top && current.left === origin.left) return
      }
      close()
    }
    document.addEventListener('pointerdown', outside, capture)
    document.addEventListener('focusin', outside, capture)
    document.addEventListener('scroll', outside, capture)
    window.addEventListener('resize', close, capture)
    window.addEventListener('blur', close, { signal: controller.signal })
    return () => controller.abort()
  }, [anchor, close])

  function dismiss() {
    close()
    anchor.row.focus({ preventScroll: true })
  }
  return createPortal(
    <div
      ref={menu}
      className="select-menu context-menu"
      role="menu"
      aria-label={label}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape' || e.key === 'Tab') {
          if (e.key === 'Escape') e.preventDefault()
          e.stopPropagation()
          dismiss()
          return
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
        if (!buttons.length) return
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? buttons.length - 1
              : (at + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length
        buttons[next].focus()
      }}
    >
      {items.map((item, index) => {
        if (!item) return null
        if (item === 'separator') return <div role="separator" key={index} />
        const Icon = item.icon
        return (
          <button
            key={item.label}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            tabIndex={-1}
            disabled={item.disabled}
            className={item.danger ? 'red' : undefined}
            onPointerMove={(e) => e.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              dismiss()
              item.onSelect()
            }}
          >
            <Icon aria-hidden />
            {item.label}
            {item.checked && <Check aria-hidden className="menu-check" />}
            {item.detail && <span className="muted">{item.detail}</span>}
          </button>
        )
      })}
    </div>,
    document.body,
  )
}
