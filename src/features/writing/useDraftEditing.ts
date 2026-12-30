import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { currentDraft, type Project, type Draft, type EditProject } from '../../shared/model'
import { canUndoChange, undoChange } from './passage'
import { undo } from './shared'
import type { Direction, DraftHistory } from './history'
import { restructure, type StructureAction } from './structure'

function focus(cursor?: Draft['cursor'], title = false) {
  if (document.querySelector('dialog[open]')) return
  const field = title
    ? document.querySelector<HTMLInputElement>('.manuscript .tex-field input')
    : cursor
      ? document.getElementById(cursor.blockId)?.querySelector('textarea')
      : document.querySelector<HTMLTextAreaElement>('.manuscript textarea')
  if (!field || field.closest('.manuscript') === null) return
  const offset = title ? field.value.length : (cursor?.offset ?? 0)
  field.setSelectionRange(offset, offset)
  field.focus({ preventScroll: true })
  const rect = field.getBoundingClientRect()
  const bar = document.querySelector('.writebar')?.getBoundingClientRect()
  if (rect.top < (bar?.bottom ?? 0) || rect.bottom > window.innerHeight)
    field.scrollIntoView({ block: 'center' })
}

export function useDraftEditing(
  project: Project,
  edit: EditProject,
  history: DraftHistory,
  notify: (text: string) => void,
  reset: () => void,
) {
  const d = currentDraft(project)
  const pending = useRef<{ cursor?: Draft['cursor']; title?: boolean } | undefined>(undefined)
  useLayoutEffect(() => {
    const target = pending.current
    pending.current = undefined
    if (target) focus(target.cursor, target.title)
  }, [d])
  const previous = history.label(project)
  const fallback = canUndoChange(d) ? '撤销修改' : d.lastInsert ? '撤销插入' : undefined
  const undoLabel = previous ?? fallback
  const redo = history.can(project, 'redo')
  function travel(dir: Direction) {
    let result: { cursor?: Draft['cursor']; title?: boolean } | undefined
    edit((p) => {
      if (p.draftId !== d.id) return
      if (dir === 'undo' && !previous && fallback) {
        const live = currentDraft(p)
        if (fallback === '撤销修改') undoChange(live, p.messages)
        else undo(live)
        result = { cursor: live.cursor }
      } else result = history.travel(p, dir)
    })
    if (!result) return
    reset()
    pending.current = result
  }
  function act(id: string, kind: StructureAction, at?: number) {
    let result: ReturnType<typeof restructure> | undefined
    edit((p) => {
      if (p.draftId === d.id) result = restructure(p, id, kind, at)
    })
    if (!result || result.error) {
      const reason = result?.error ?? '当前文稿已切换'
      if (!document.querySelector('dialog[open]')) notify(reason)
      return reason
    }
    reset()
    pending.current = result
    return undefined
  }
  function keyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.nativeEvent.isComposing || e.defaultPrevented || document.querySelector('dialog[open]')) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      e.preventDefault()
      const forward = e.code === 'KeyY' || e.shiftKey
      if (forward ? redo : undoLabel) travel(forward ? 'redo' : 'undo')
      return
    }
    if (!(e.target instanceof HTMLTextAreaElement)) return
    const block = e.target.closest('.paragraph')
    if (!block?.id) return
    const { selectionStart: start, selectionEnd: end } = e.target
    if (
      mod &&
      !e.altKey &&
      !e.shiftKey &&
      (e.key === 'Enter' || (e.key === 'Backspace' && start === 0 && end === 0))
    ) {
      e.preventDefault()
      if (start !== end) {
        notify('请先将光标放到拆分位置')
        return
      }
      act(block.id, e.key === 'Enter' ? 'split' : 'merge', start)
    } else if (e.altKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const up = e.key === 'ArrowUp'
      act(block.id, mod ? (up ? 'sectionUp' : 'sectionDown') : up ? 'up' : 'down', start)
    }
  }
  return { act, keyDown, undoLabel, redo, travel }
}
export type DraftEditing = ReturnType<typeof useDraftEditing>
