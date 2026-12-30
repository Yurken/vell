import { useEffect, useLayoutEffect, useState } from 'react'
import { uid, type Source } from '../../shared/model'
import { anchorKey, markKey } from './annotations'
import { attachCaption } from './captions'
import { paintText, styleFields, type InkColor, type Shape, type TextStyle } from './markup'
import type { ReaderProps, PdfAnnotation } from './shared'
import { usePageWidth } from './usePdfPage'

type Mode = 'list' | 'thumbs' | 'draw' | 'figures' | 'caption'
type Change = { before: PdfAnnotation[]; after: PdfAnnotation[] }

export function useAnnotations(
  props: ReaderProps,
  closeFind: () => void,
  pane: React.RefObject<HTMLDivElement | null>,
) {
  const { annotations = [], onAnnotations, onPage, page, remarkSide, onRemarkSide } = props
  const [mode, setMode] = useState<Mode>()
  const [shape, setShape] = useState<Shape>('area')
  const [color, setColor] = useState<InkColor>('amber')
  const [editing, setEditing] = useState<PdfAnnotation>()
  const [history, setHistory] = useState<Change[]>([])
  const [jump, setJump] = useState<Source>()
  const [pending, setPending] = useState<Source>()
  const caption = mode === 'caption' && pending?.page === page ? pending : undefined
  const [tools, setTools] = useState(false)
  const { ref: stage, width } = usePageWidth()
  // Measure the entire reading area, not the PDF pane, so opening the rail
  // cannot trigger its own collapse. Preserve space for both sheets.
  const floating = props.split || width < (props.spread ? 840 : 625) || !onRemarkSide
  const dock = !floating ? remarkSide : undefined
  const showList = mode === 'list' || !!dock
  // Selection actions live outside the reader, and closing a dialog can
  // restore focus to an unrelated input. Keep a focused toolbar button usable.
  useLayoutEffect(() => {
    if (!history.length || document.querySelector('dialog[open], [aria-modal="true"]')) return
    const active = document.activeElement
    if (active?.matches('button:enabled') && active.closest('.rd-root')?.contains(pane.current)) return
    pane.current?.focus({ preventScroll: true })
  }, [history, pane])

  function toggleList() {
    close()
    if (floating) setMode(mode === 'list' ? undefined : 'list')
    else onRemarkSide?.(dock ? undefined : 'right')
  }
  function draw(value: Shape) {
    setShape(value)
    setMode(mode === 'draw' && value === shape ? undefined : 'draw')
  }
  useEffect(() => {
    if (mode !== 'draw' && mode !== 'caption') return
    if (mode === 'caption' && !caption) {
      setMode(undefined)
      return
    }
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMode(undefined)
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [mode, caption])
  function close() {
    setMode(undefined)
    setEditing(undefined)
  }
  function commit(next: PdfAnnotation[]) {
    if (!onAnnotations) return
    if (JSON.stringify(next) !== JSON.stringify(annotations)) {
      setHistory([...history.slice(-19), { before: annotations, after: next }])
      onAnnotations(next)
    }
    close()
  }
  const last = history.at(-1)
  const canUndo = !!last && JSON.stringify(last.after) === JSON.stringify(annotations)
  function undo() {
    if (!canUndo) return
    setHistory(history.slice(0, -1))
    onAnnotations?.(last.before)
    close()
    setJump(undefined)
  }
  function paint(sources: Source[], style: TextStyle) {
    commit(paintText(annotations, sources, style, color))
  }
  function open(source: Source, exact?: PdfAnnotation) {
    const existing = exact ?? annotations.find((a) => markKey(a.source) === markKey(source))
    const style = source.rect ? shape : source.quote ? 'highlight' : 'page'
    setMode(undefined)
    const item = existing ?? { id: uid(), source, note: '', ...styleFields(style, color) }
    setEditing(caption && source.rect && !exact ? { ...item, source: attachCaption(source, caption) } : item)
  }
  function save(next: PdfAnnotation) {
    if (!editing || next.id !== editing.id) return
    if (
      next.source.rect &&
      jump &&
      (anchorKey(jump) === anchorKey(editing.source) ||
        (jump.page === editing.source.page &&
          !jump.rect &&
          jump.start !== undefined &&
          jump.start === editing.source.start))
    )
      setJump(next.source)
    if (annotations.some((a) => a.id === next.id))
      commit(annotations.map((a) => (a.id === next.id ? next : a)))
    else commit([...annotations, next])
  }
  function remove() {
    if (!editing) return
    commit(annotations.filter((item) => item.id !== editing.id))
    setJump(undefined)
  }
  function locate(source: Source) {
    closeFind()
    if (page !== source.page || props.focus) onPage(source.page)
    setJump({ ...source })
    close()
  }
  function beginFigure(source: Source) {
    locate(source)
    setShape('area')
    setTools(true)
    setPending(source)
    setMode('caption')
  }
  const saved = editing && annotations.find((item) => item.id === editing.id)
  return {
    mode,
    caption,
    beginFigure,
    setMode,
    tools,
    setTools,
    stage,
    dock,
    showList,
    toggleList,
    switchSide: () => onRemarkSide?.(dock === 'right' ? 'left' : 'right'),
    shape,
    draw,
    color,
    setColor,
    paint,
    editing,
    saved,
    annotations,
    open,
    close,
    save,
    remove,
    canUndo,
    undo,
    locate,
    jump,
  }
}
export type AnnotationTools = ReturnType<typeof useAnnotations>
