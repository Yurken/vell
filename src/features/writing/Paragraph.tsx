import { useLayoutEffect, useRef } from 'react'
import type { Block, Draft } from '../../shared/model'

export function Paragraph({
  b,
  onEdit,
  onCaret,
  restore,
}: {
  b: Block
  onEdit: (t: string, end: number) => void
  onCaret: (start: number, end: number, backward: boolean) => void
  restore?: Draft['cursor']
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const initial = useRef({ restore, onCaret })
  const restoring = useRef(false)
  useLayoutEffect(() => {
    const t = ref.current!
    const parent = t.parentElement!
    const resize = () => {
      // Collapsing the last paragraph to one row for measurement can clamp
      // the whole manuscript to scrollTop=0 before the new height is known.
      const pane = t.closest<HTMLElement>('.scroller')
      const top = pane?.scrollTop
      t.style.height = 'auto'
      t.style.height = t.scrollHeight + 2 + 'px'
      if (pane && top) pane.scrollTop = top
    }
    resize()
    let width = parent.clientWidth
    const obs = new ResizeObserver(() => {
      if (parent.clientWidth === width) return
      width = parent.clientWidth
      resize()
    })
    obs.observe(parent)
    return () => obs.disconnect()
  }, [b.text])
  useLayoutEffect(() => {
    const t = ref.current!
    if (initial.current.restore !== undefined) {
      const { offset, end, backward } = initial.current.restore
      const at = Math.max(0, Math.min(offset, t.value.length))
      const to = end && end > at && end <= t.value.length ? end : at
      // WebKit dispatches focus with a temporary caret before applying the selection.
      restoring.current = true
      if (!document.querySelector('dialog[open]')) t.focus({ preventScroll: true })
      t.setSelectionRange(at, to, backward ? 'backward' : 'forward')
      restoring.current = false
      if (to > at) initial.current.onCaret(at, to, !!backward)
    }
  }, [])
  function capture(t: HTMLTextAreaElement) {
    if (restoring.current) return
    onCaret(t.selectionStart, t.selectionEnd, t.selectionDirection === 'backward')
  }
  return (
    <textarea
      ref={ref}
      data-capture="文稿选区"
      rows={1}
      aria-label={b.section ? '章节标题' : '段落正文'}
      placeholder={b.section ? '章节标题' : '输入 LaTeX 正文…'}
      spellCheck={false}
      autoCorrect="off"
      autoCapitalize="off"
      value={b.text}
      onChange={(e) => onEdit(e.target.value, e.target.selectionStart)}
      onSelect={(e) => capture(e.currentTarget)}
      onFocus={(e) => capture(e.currentTarget)}
    />
  )
}
