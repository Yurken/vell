import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from './IconButton'
import { useToolbarHint } from './useToolbarHint'
import './toolbarHint.css'

function ToolbarHint({ anchor, text }: { anchor: HTMLButtonElement; text: string }) {
  const hint = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!anchor.ownerDocument.defaultView) return
    const { innerWidth, innerHeight } = anchor.ownerDocument.defaultView
    const node = hint.current!
    const rect = anchor.getBoundingClientRect()
    const rail = anchor.closest('#rail')
    if (rail && !anchor.closest('.rail-top')) {
      const y = rect.top + (rect.height - node.offsetHeight) / 2
      node.style.left = rail.getBoundingClientRect().right + 5 + 'px'
      node.style.top = Math.max(8, Math.min(y, innerHeight - node.offsetHeight - 8)) + 'px'
      return
    }
    const bottom = anchor
      .closest('.top, .panel-tabs, .lefttop, .rail-top, .split-head')
      ?.getBoundingClientRect().bottom
    const x = rect.left + (rect.width - node.offsetWidth) / 2
    const below = (bottom ?? rect.bottom) + 5
    const composer = anchor.closest('.composer, .cx-composer')?.getBoundingClientRect()
    const top = composer && composer.top >= node.offsetHeight + 13 ? composer.top : rect.top
    const above = top - node.offsetHeight - 5
    node.style.left = Math.max(8, Math.min(x, innerWidth - node.offsetWidth - 8)) + 'px'
    node.style.top = (below + node.offsetHeight <= innerHeight - 8 || above < 8 ? below : above) + 'px'
  }, [anchor, text])
  return createPortal(
    <div
      className="toolbar-hint"
      style={text.includes('\n') ? { whiteSpace: 'pre-line' } : undefined}
      data-rail={anchor.closest('#rail') ? '' : undefined}
      role="tooltip"
      ref={hint}
    >
      {text}
    </div>,
    anchor.closest('dialog[open]') ?? anchor.ownerDocument.body,
  )
}

export function ToolbarIcon({
  label,
  title = label,
  count,
  showHintOnPress,
  children,
  ...props
}: ComponentProps<typeof IconButton> & { count?: number; showHintOnPress?: boolean }) {
  const { anchor, events, show } = useToolbarHint(false)
  return (
    <>
      <IconButton
        label={label}
        title={undefined}
        data-tool=""
        onClick={showHintOnPress ? (event) => show(event.currentTarget) : undefined}
        {...props}
        {...events}
      >
        {children}
        {!!count && (
          <span className="tool-count" aria-hidden>
            {count}
          </span>
        )}
      </IconButton>
      {anchor && <ToolbarHint anchor={anchor} text={title} />}
    </>
  )
}

export function ToolbarText({
  title,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { title: string }) {
  const { anchor, events } = useToolbarHint(true)
  return (
    <>
      <button type="button" {...props} {...events} />
      {anchor && <ToolbarHint anchor={anchor} text={title} />}
    </>
  )
}
