import { useEffect, useState } from 'react'
import { uid, type Source } from '../../shared/model'
import { anchorKey } from './annotations'
import type { ReaderProps, PdfAnnotation } from './shared'

type Mode = 'list' | 'thumbs' | 'draw'
type Change = { before: PdfAnnotation[]; after: PdfAnnotation[] }

export function useAnnotations(props: ReaderProps) {
  const { annotations = [], onAnnotations, onPage, page } = props
  const [mode, setMode] = useState<Mode>()
  const [editing, setEditing] = useState<PdfAnnotation>()
  const [history, setHistory] = useState<Change[]>([])
  const [jump, setJump] = useState<Source>()
  const [tools, setTools] = useState(false)
  useEffect(() => {
    if (mode !== 'draw') return
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMode(undefined)
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [mode])
  const close = () => {
    setMode(undefined)
    setEditing(undefined)
  }
  function commit(next: PdfAnnotation[]) {
    if (!onAnnotations) return
    setHistory([...history.slice(-19), { before: annotations, after: next }])
    onAnnotations(next)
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
  function open(source: Source, quick = false) {
    const existing = annotations.find((item) => anchorKey(item.source) === anchorKey(source))
    const item = existing ?? { id: uid(), source, note: '' }
    setMode(undefined)
    if (quick && !existing) commit([...annotations, item])
    else setEditing(item)
  }
  function save(note: string) {
    if (!editing) return
    const next = { ...editing, note: note.trim() }
    commit([...annotations.filter((item) => item.id !== editing.id), next])
  }
  function remove() {
    if (!editing) return
    commit(annotations.filter((item) => item.id !== editing.id))
    setJump(undefined)
  }
  function locate(source: Source) {
    if (page !== source.page || props.focus) onPage(source.page)
    setJump(source)
    close()
  }
  const saved = !!editing && annotations.some((item) => item.id === editing.id)
  return {
    mode,
    setMode,
    tools,
    setTools,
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
