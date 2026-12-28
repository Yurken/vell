import { useLayoutEffect, useRef } from 'react'
import type { Block } from '../../shared/model'

export function Paragraph({
  b,
  onEdit,
  onCaret,
  restore,
}: {
  b: Block
  onEdit: (t: string, end: number) => void
  onCaret: (start: number, end: number) => void
  restore?: number
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const initial = useRef(restore)
  useLayoutEffect(() => {
    const t = ref.current!
    const resize = () => {
      t.style.height = 'auto'
      t.style.height = t.scrollHeight + 2 + 'px'
    }
    resize()
    const obs = new ResizeObserver(resize)
    obs.observe(t.parentElement!)
    return () => obs.disconnect()
  }, [b.text])
  useLayoutEffect(() => {
    const t = ref.current!
    if (initial.current !== undefined) {
      t.setSelectionRange(initial.current, initial.current)
      t.focus({ preventScroll: true })
    }
  }, [])
  return (
    <textarea
      ref={ref}
      data-capture="文稿选区"
      rows={1}
      aria-label={b.section ? '章节标题' : '段落正文'}
      placeholder={b.section ? '章节标题' : '开始写作…'}
      value={b.text}
      onChange={(e) => onEdit(e.target.value, e.target.selectionStart)}
      onSelect={(e) => onCaret(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
      onFocus={(e) => onCaret(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
    />
  )
}
