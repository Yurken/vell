import { useLayoutEffect, useRef } from 'react'
import type { EditProject, Note, Project } from '../../shared/model'
import { editNoteView } from '../workspace/edits'
import { savedView, type ViewFields } from './noteView'

// Keep the last native scroll event, even when the user immediately changes
// tab. The store checks the revision again before accepting a delayed update.
export function useViewScroll(note: Note, edit: EditProject) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pending = useRef<(() => void) | undefined>(undefined)
  function flush() {
    clearTimeout(timer.current)
    timer.current = undefined
    const apply = pending.current
    pending.current = undefined
    apply?.()
  }
  useLayoutEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [note.id])
  return (fields: ViewFields, unchanged: boolean) => {
    if (unchanged) {
      pending.current = undefined
      return
    }
    const save = () => edit(editNoteView(note.id, note.modified, fields))
    if (timer.current !== undefined) {
      pending.current = save
      return
    }
    timer.current = setTimeout(flush, 90)
    save()
  }
}

export function useListPosition(p: Project, note: Note, edit: EditProject, filter: string) {
  const list = useRef<HTMLDivElement>(null)
  const last = useRef<{ id: string; filter: string } | undefined>(undefined)
  const scroll = useViewScroll(note, edit)
  const top = savedView(p, note).listTop
  useLayoutEffect(() => {
    const el = list.current
    const before = last.current
    if (!el || (before?.id === note.id && before.filter === filter)) return
    last.current = { id: note.id, filter }
    if (before?.id === note.id && before.filter !== filter) {
      el.scrollTop = 0
      return
    }
    const row = el.querySelector('.nt-item[aria-current="true"]')
    const bounds = el.getBoundingClientRect()
    const target = row?.getBoundingClientRect()
    // Selecting a visible item should not shift it under the pointer.
    const visible = target && target.top >= bounds.top && target.bottom <= bounds.bottom
    if (top !== undefined && (!before || !visible)) el.scrollTop = top
    else if (target && !visible)
      el.scrollTop += target.top < bounds.top ? target.top - bounds.top : target.bottom - bounds.bottom
    if (el.scrollTop !== (top ?? 0)) scroll({ listTop: el.scrollTop }, false)
  }, [note.id, filter, top, scroll])
  return { list, save: (listTop: number) => scroll({ listTop }, listTop === (top ?? 0)) }
}
