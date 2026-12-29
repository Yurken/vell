import type { Topic } from 'mind-elixir'
import { maxOffset, type NodeDetails } from './options'
import type { Canvas } from './tree'

const clamp = (v: number) => Math.min(maxOffset, Math.max(-maxOffset, Math.round(v)))
export function freePosition(
  mind: Canvas,
  details: () => Map<string, NodeDetails>,
  commit: (id: string, patch: NodeDetails) => void,
  signal: AbortSignal,
) {
  let drag:
    | { id: string; pointer: number; x: number; y: number; dx: number; dy: number; box: HTMLElement }
    | undefined
  const capture = { capture: true, signal }
  const offset = (event: PointerEvent, d: NonNullable<typeof drag>) => ({
    x: clamp(d.dx + (event.clientX - d.x) / mind.scaleVal),
    y: clamp(d.dy + (event.clientY - d.y) / mind.scaleVal),
  })
  const host = mind.container
  host.addEventListener(
    'pointerdown',
    (event) => {
      if (
        event.button !== 0 ||
        drag ||
        event.metaKey ||
        event.ctrlKey ||
        !(event.target instanceof HTMLElement)
      )
        return
      if (event.target.closest('#input-box')) return
      const topic = event.target.closest<Topic>('.me-tpc')
      const box = topic?.parentElement?.parentElement
      if (!topic || !box?.classList.contains('mm-draggable')) return
      // Don't start the library's reparenting drag at the same time.
      event.stopPropagation()
      topic.setPointerCapture(event.pointerId)
      host.focus({ preventScroll: true })
      mind.selectNode(topic)
      const id = topic.nodeObj.id
      const original = details().get(id)?.branch?.position
      drag = {
        id,
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dx: original?.x ?? 0,
        dy: original?.y ?? 0,
        box,
      }
    },
    capture,
  )
  host.addEventListener(
    'dragstart',
    (e) => {
      if (drag) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    capture,
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || drag.pointer !== e.pointerId) return
      if (!drag.box.classList.contains('mm-moving') && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4)
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      const pos = offset(e, drag)
      drag.box.classList.add('mm-moving')
      drag.box.style.transform = `translate(${pos.x - drag.dx}px,${pos.y - drag.dy}px)`
    },
    capture,
  )
  const finish = (e?: PointerEvent) => {
    if (!drag || (e && e.pointerId !== drag.pointer)) return
    const d = drag
    drag = undefined
    if (!d.box.classList.contains('mm-moving')) return
    d.box.classList.remove('mm-moving')
    d.box.style.transform = ''
    if (e?.type !== 'pointerup') return
    e.stopImmediatePropagation()
    const position = offset(e, d)
    if (!d.box.isConnected) return
    commit(d.id, { branch: { ...details().get(d.id)?.branch, position } })
  }
  window.addEventListener('pointerup', finish, capture)
  window.addEventListener('pointercancel', finish, capture)
  // A descendant losing focus (e.g. the free-position checkbox) is not a window blur.
  window.addEventListener('blur', () => finish(), { signal })
}
