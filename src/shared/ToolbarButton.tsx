import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from './IconButton'
import { useToolbarHint } from './useToolbarHint'
import './toolbarHint.css'

function ToolbarHint({ anchor, text }: { anchor: HTMLButtonElement; text: string }) {
  const hint = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = hint.current!
    const rect = anchor.getBoundingClientRect()
    const bottom = anchor.closest('.top, .panel-tabs, .lefttop, .split-head')?.getBoundingClientRect().bottom
    const x = rect.left + (rect.width - node.offsetWidth) / 2
    const below = (bottom ?? rect.bottom) + 5
    const above = rect.top - node.offsetHeight - 5
    node.style.left = Math.max(8, Math.min(x, window.innerWidth - node.offsetWidth - 8)) + 'px'
    node.style.top = (below + node.offsetHeight <= window.innerHeight - 8 || above < 8 ? below : above) + 'px'
  }, [anchor, text])
  return createPortal(
    <div className="toolbar-hint" role="tooltip" ref={hint}>
      {text}
    </div>,
    anchor.closest('dialog[open]') ?? document.body,
  )
}

export function ToolbarIcon({
  label,
  title = label,
  count,
  children,
  ...props
}: ComponentProps<typeof IconButton> & { count?: number }) {
  const { anchor, events } = useToolbarHint(false)
  return (
    <>
      <IconButton label={label} title={undefined} data-tool="" {...props} {...events}>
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
