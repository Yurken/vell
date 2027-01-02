import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import './selectMenu.css'

const menuId = 'vell-select-options'
const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp', 'Enter', ' ', 'F4']
const printable = (e: KeyboardEvent) => e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey

// Moving a panel between documents preserves the nodes' original prototypes.
function isElement(target: EventTarget | null): target is Element {
  return !!target && 'nodeType' in target && target.nodeType === Node.ELEMENT_NODE
}
function isSelect(target: EventTarget | null): target is HTMLSelectElement {
  return isElement(target) && target.localName === 'select'
}

function optionsFor(field: HTMLSelectElement) {
  return Array.from(field.options).flatMap((option) => {
    const group = option.closest('optgroup')
    if (option.hidden || group?.hidden) return []
    return [{ option, group, disabled: option.disabled || !!group?.disabled }]
  })
}
type Menu = { field: HTMLSelectElement; options: ReturnType<typeof optionsFor>; current: number }

// Keep the select as the form and focus owner, including in dialogs. Only its
// popup is replaced, so labels, validation and controlled values stay intact.
export function SelectMenu({ owner = document }: { owner?: Document }) {
  const [menu, setMenu] = useState<Menu>()
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!owner.defaultView) return
    const view = owner.defaultView
    function dropdown(target: EventTarget | null) {
      if (!isSelect(target) || target.ownerDocument !== owner) return null
      return !target.multiple && target.size <= 1 && !target.matches(':disabled') ? target : null
    }
    let open: Menu | undefined
    let anchorRect: DOMRect | undefined
    let prefix = ''
    let typed = 0
    let observer: MutationObserver | undefined
    function close() {
      if (!open) return
      observer?.disconnect()
      const { field } = open
      for (const key of ['aria-expanded', 'aria-controls', 'aria-activedescendant'])
        field.removeAttribute(key)
      open = undefined
      prefix = ''
      setMenu(undefined)
    }
    function highlight(current: number) {
      if (!open || current < 0 || open.options[current]?.disabled) return
      open.field.setAttribute('aria-activedescendant', menuId + '-' + current)
      open = { ...open, current }
      setMenu(open)
    }
    function show(field: HTMLSelectElement) {
      close()
      const options = optionsFor(field)
      if (!options.length) return
      field.focus({ preventScroll: true })
      anchorRect = field.getBoundingClientRect()
      field.setAttribute('aria-expanded', 'true')
      field.setAttribute('aria-controls', menuId)
      const selected = options.findIndex((row) => row.option.selected && !row.disabled)
      open = { field, options, current: -1 }
      setMenu(open)
      highlight(selected >= 0 ? selected : options.findIndex((o) => !o.disabled))
      observer = new view.MutationObserver((changes) => {
        if (!field.isConnected || !dropdown(field) || changes.some((change) => field.contains(change.target)))
          close()
      })
      observer.observe(owner.body, { childList: true, subtree: true })
      observer.observe(field, {
        attributes: true,
        attributeFilter: ['disabled', 'hidden', 'value', 'label'],
        characterData: true,
        subtree: true,
        childList: true,
      })
    }
    function choose(index: number) {
      if (!open) return
      const { field, options } = open
      const item = options[index]
      if (!item || item.disabled || !field.contains(item.option) || item.option.matches(':disabled')) return
      close()
      if (item.option.selected) return
      field.selectedIndex = item.option.index
      field.dispatchEvent(new view.Event('input', { bubbles: true }))
      field.dispatchEvent(new view.Event('change', { bubbles: true }))
    }
    const inside = (target: EventTarget | null): target is Element =>
      isElement(target) && !!list.current?.contains(target)
    function pointer(e: PointerEvent) {
      if (open && e.target !== open.field && !inside(e.target)) close()
    }
    function hover(e: PointerEvent) {
      if (!open || !inside(e.target)) return
      const choice = e.target.closest<HTMLElement>('[role=option]')
      if (choice && Number(choice.dataset.index) !== open.current) highlight(Number(choice.dataset.index))
    }
    function down(e: MouseEvent) {
      if (e.button !== 0) return
      if (dropdown(e.target) || inside(e.target)) e.preventDefault()
    }
    function click(e: MouseEvent) {
      const field = dropdown(e.target)
      if (field) {
        e.preventDefault()
        if (field === open?.field) close()
        else show(field)
      } else if (inside(e.target)) {
        const choice = e.target.closest<HTMLElement>('[role=option]')
        if (choice) choose(Number(choice.dataset.index))
      }
    }
    function keyboard(e: KeyboardEvent) {
      const field = dropdown(e.target)
      if (!field || e.isComposing) return
      if (e.key === 'Tab') return close()
      if ((!open || e.key !== 'Escape') && !keys.includes(e.key) && !printable(e)) return
      e.preventDefault()
      e.stopPropagation()
      if (open && (e.key === 'Escape' || e.key === 'F4' || (e.altKey && e.key === 'ArrowUp'))) return close()
      if (open && (e.key === 'Enter' || e.key === ' ')) return choose(open.current)
      if (!open) {
        show(field)
        if (!open || [' ', 'Enter', 'F4'].includes(e.key) || e.altKey) return
      }
      const { options, current } = open
      const enabled = options.map((_, i) => i).filter((i) => !options[i].disabled)
      if (!enabled.length) return
      if (printable(e)) {
        const letter = e.key.toLowerCase()
        prefix = (e.timeStamp - typed > 700 || prefix === letter ? '' : prefix) + letter
        typed = e.timeStamp
        const start = enabled.indexOf(current) + Number(prefix.length === 1)
        const match = [...enabled.slice(start), ...enabled.slice(0, start)].find((i) =>
          options[i].option.label.trim().toLowerCase().startsWith(prefix),
        )
        if (match !== undefined) highlight(match)
        return
      }
      const step = e.key.startsWith('Page') ? 8 : 1
      const at = enabled.indexOf(current) + (e.key.endsWith('Up') ? -step : step)
      highlight(
        e.key === 'Home'
          ? enabled[0]
          : e.key === 'End'
            ? enabled[enabled.length - 1]
            : enabled[Math.min(enabled.length - 1, Math.max(0, at))],
      )
    }
    function scroll(e: Event) {
      if (!open || inside(e.target)) return
      // Tabbing into a scrolled form can deliver the focus scroll after
      // the keyboard has already opened the list at its new position.
      const rect = open.field.getBoundingClientRect()
      if (rect.top !== anchorRect?.top || rect.left !== anchorRect?.left) close()
    }
    function blur(e: FocusEvent) {
      if (e.target === open?.field || e.target === view) close()
    }
    const controller = new view.AbortController()
    const capture = { capture: true, signal: controller.signal }
    owner.addEventListener('pointerdown', pointer, capture)
    owner.addEventListener('mousedown', down, capture)
    owner.addEventListener('pointermove', hover, capture)
    owner.addEventListener('click', click, capture)
    owner.addEventListener('keydown', keyboard, capture)
    owner.addEventListener('scroll', scroll, capture)
    view.addEventListener('blur', blur, capture)
    view.addEventListener('resize', close, capture)
    // The privacy lock is dispatched by the main window for all documents.
    window.addEventListener('vell-cover', close, true)
    return () => {
      window.removeEventListener('vell-cover', close, true)
      controller.abort()
      close()
    }
  }, [owner])

  const anchor = menu?.field
  useLayoutEffect(() => {
    const panel = list.current
    if (!panel || !anchor || !anchor.ownerDocument.defaultView) return
    const { innerHeight, innerWidth } = anchor.ownerDocument.defaultView
    const rect = anchor.getBoundingClientRect()
    const above = rect.top - 12
    const below = innerHeight - rect.bottom - 12
    panel.style.minWidth = Math.min(Math.max(rect.width, 140), innerWidth - 16) + 'px'
    const up = below < panel.offsetHeight && above > below
    panel.style.maxHeight = Math.min(320, up ? above : below) + 'px'
    panel.style.top = (up ? rect.top - panel.offsetHeight - 4 : rect.bottom + 4) + 'px'
    const edge = anchor.closest('dialog[open], .task-panel')?.getBoundingClientRect().right ?? innerWidth
    const left = rect.left + panel.offsetWidth > edge - 8 ? rect.right - panel.offsetWidth : rect.left
    panel.style.left = Math.max(8, Math.min(left, innerWidth - panel.offsetWidth - 8)) + 'px'
  }, [anchor])
  useLayoutEffect(() => {
    const panel = list.current
    const row = panel?.querySelector<HTMLElement>('[data-active=true]')
    if (!panel || !row) return
    if (row.offsetTop < panel.scrollTop) panel.scrollTop = row.offsetTop - 4
    else if (row.offsetTop + row.offsetHeight > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = row.offsetTop + row.offsetHeight - panel.clientHeight + 4
  }, [menu])
  if (!menu) return null
  const { field, options, current } = menu
  return createPortal(
    <div
      id={menuId}
      className="select-menu"
      ref={list}
      role="listbox"
      aria-label={
        (field.getAttribute('aria-label') || field.labels?.[0]?.firstChild?.textContent?.trim() || '') +
        '选项'
      }
    >
      {options.map(({ option, group, disabled }, i) => (
        <div key={option.index}>
          {group && group !== options[i - 1]?.group && <div className="select-group">{group.label}</div>}
          <div
            id={menuId + '-' + i}
            role="option"
            aria-selected={option.selected}
            aria-disabled={disabled}
            data-active={i === current}
            data-index={i}
          >
            <span>{option.label}</span>
            {option.selected && <Check aria-hidden />}
          </div>
        </div>
      ))}
    </div>,
    field.closest('dialog[open]') ?? field.ownerDocument.body,
  )
}
