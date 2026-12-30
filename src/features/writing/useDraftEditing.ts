import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { currentDraft, type Project, type Draft, type EditProject } from '../../shared/model'
import { canUndoChange, undoChange } from './passage'
import { undo } from './shared'
import type { Direction, DraftHistory } from './history'
import { restructure, type StructureAction } from './structure'
import { writeDraft, writeSource, writeTexFile } from '../workspace/edits'
import { sourceView } from './texWriter'

function inlineStyle(input: HTMLTextAreaElement, command: string) {
  const { value, selectionStart: start, selectionEnd: end } = input
  const prefix = '\\' + command + '{'
  const selected = value.slice(start, end)
  const remove =
    start >= prefix.length && value.slice(start - prefix.length, start) === prefix && value[end] === '}'
  const left = remove ? start - prefix.length : start + prefix.length
  const text = remove
    ? value.slice(0, left) + selected + value.slice(end + 1)
    : value.slice(0, start) + prefix + selected + '}' + value.slice(end)
  return { text, left, right: left + selected.length }
}

function focus(cursor?: Draft['cursor'], title = false) {
  if (document.querySelector('dialog[open]')) return
  const source = document.querySelector<HTMLTextAreaElement>('.manuscript .tex-source')
  if (source) return source.focus({ preventScroll: true })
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
  const styled = useRef<
    { input: HTMLTextAreaElement; left: number; right: number; text: string } | undefined
  >(undefined)
  const pending = useRef<{ cursor?: Draft['cursor']; title?: boolean } | undefined>(undefined)
  useLayoutEffect(() => {
    const selection = styled.current
    styled.current = undefined
    if (selection && selection.input.value === selection.text)
      selection.input.setSelectionRange(selection.left, selection.right)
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
    const input = e.target
    const source = input.classList.contains('tex-source')
    const block = e.target.closest('.paragraph')
    const command = ({ KeyB: 'textbf', KeyI: 'textit', KeyU: 'underline' } as Record<string, string>)[e.code]
    if (mod && !e.altKey && !e.shiftKey && command && (source || block?.id)) {
      e.preventDefault()
      const result = inlineStyle(input, command)
      styled.current = { input, ...result }
      if (input.dataset.file)
        edit(
          writeTexFile(
            d.id,
            input.dataset.file,
            input.value,
            result.text,
            input.selectionStart,
            result.left,
            notify,
          ),
        )
      else if (source)
        edit(
          writeSource(d.id, sourceView(project, d), result.text, input.selectionStart, result.left, notify),
        )
      else if (block) edit(writeDraft(d.id, { blockId: block.id, text: result.text, offset: result.left }))
      return
    }
    if (source) return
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
