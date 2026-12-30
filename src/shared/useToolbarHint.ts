import { useEffect, useState, type FocusEvent, type PointerEvent } from 'react'

function clipped(button: HTMLButtonElement) {
  const text = button.querySelector('span')
  if (!text) return false
  if (!text.clientWidth || text.scrollWidth > text.clientWidth) return true
  // A short title may also be partially outside the horizontally scrolling strip.
  const strip = button.closest('.tabs')?.getBoundingClientRect()
  const rect = text.getBoundingClientRect()
  return !!strip && (rect.left < strip.left - 1 || rect.right > strip.right + 1)
}

export function useToolbarHint(onlyClipped: boolean) {
  const [target, setTarget] = useState<HTMLButtonElement>()
  const [anchor, setAnchor] = useState<HTMLButtonElement>()
  function clear() {
    setTarget(undefined)
    setAnchor(undefined)
  }
  useEffect(() => {
    if (!target || (onlyClipped && !clipped(target))) return
    const view = target.ownerDocument.defaultView
    if (!view) return
    const timer = view.setTimeout(() => {
      if (target.isConnected && target.ownerDocument.defaultView === view) setAnchor(target)
    }, 480)
    const controller = new view.AbortController()
    const { signal } = controller
    for (const name of ['resize', 'keydown', 'pointerdown'])
      view.addEventListener(name, clear, { capture: true, signal })
    // The answer can auto-scroll while the composer stays in place.
    view.addEventListener(
      'scroll',
      (e) => {
        if (!(e.target instanceof view.Node) || e.target.contains(target)) clear()
      },
      { capture: true, signal },
    )
    view.addEventListener('blur', clear, { signal })
    window.addEventListener('vell-cover', clear)
    // WebKit can fire pointerover under a stationary cursor after a dialog closes.
    // Dismiss a keyboard hint when the pointer actually moves to another tool.
    view.addEventListener(
      'pointermove',
      (e) => {
        if (!target.contains(e.target as Node)) clear()
      },
      { signal },
    )
    return () => {
      window.removeEventListener('vell-cover', clear)
      view.clearTimeout(timer)
      controller.abort()
    }
  }, [target, onlyClipped])
  return {
    anchor,
    show(button: HTMLButtonElement) {
      setTarget(button)
      setAnchor(button)
    },
    events: {
      onPointerEnter(event: PointerEvent<HTMLButtonElement>) {
        if (!event.buttons && event.pointerType !== 'touch') setTarget(event.currentTarget)
      },
      onFocus(event: FocusEvent<HTMLButtonElement>) {
        if (event.currentTarget.matches(':focus-visible')) setTarget(event.currentTarget)
      },
      onPointerLeave: clear,
      onBlur: clear,
    },
  }
}
