import { useLayoutEffect, useRef } from 'react'
import { currentDraft, type EditProject, type Project } from '../../shared/model'
import { writeTexPosition, writeSource, writeTexFile } from '../workspace/edits'
import type { TexFile } from '../../shared/model'
import type { PassageRange } from './passage'
import { sourceView } from './texWriter'
import { revealTexPosition, sourceEditors } from './focusPassage'
import { mainFile, texCursor } from './texFiles'

type Props = {
  project: Project
  file?: TexFile
  edit: EditProject
  position?: number
  notify: (message: string) => void
  setRange: (range?: PassageRange) => void
}

export function SourceEditor({ project, edit, position, setRange, notify, file }: Props) {
  const draft = currentDraft(project)
  const view = file ? undefined : sourceView(project, draft)
  const value = file?.text ?? view!.text
  const name = file?.name ?? mainFile(draft)
  const field = useRef<HTMLTextAreaElement>(null)
  const start = useRef(0)
  useLayoutEffect(() => {
    const input = field.current!
    if (view) sourceEditors.set(input, view)
    return () => {
      sourceEditors.delete(input)
    }
  }, [view])
  useLayoutEffect(() => {
    const input = field.current!
    const owner = input.closest<HTMLElement>('.scroller')!
    const resize = () => {
      const top = owner.scrollTop
      input.style.height = 'auto'
      input.style.height = input.scrollHeight + 2 + 'px'
      owner.scrollTop = top
    }
    resize()
    let width = input.clientWidth
    const observer = new ResizeObserver(() => {
      if (width === input.clientWidth) return
      width = input.clientWidth
      resize()
    })
    observer.observe(input)
    return () => observer.disconnect()
  }, [value])
  const initial = useRef(position !== undefined ? { name, offset: position } : draft.cursor?.tex)
  const previous = useRef(draft.cursor?.tex)
  const captureSelection = useRef(selection)
  useLayoutEffect(() => {
    captureSelection.current = selection
    // An assistant or MCP jump may select another reference in the same file.
    // Do not replay the user's own selection while typing or dragging.
    const target = draft.cursor?.tex
    const input = field.current!
    const changed =
      target?.end !== undefined &&
      (previous.current?.offset !== target.offset || previous.current.end !== target.end) &&
      (input.selectionStart !== target.offset || input.selectionEnd !== target.end)
    previous.current = target
    const saved = initial.current ?? (changed ? target : undefined)
    initial.current = undefined
    if (!saved || saved.name !== name || document.querySelector('dialog[open]')) return
    const at = Math.min(saved.offset, input.value.length)
    const end =
      draft.cursor?.selectionAt === (draft.modified ?? 0) && saved.end && saved.end <= input.value.length
        ? Math.max(at, saved.end)
        : at
    input.focus({ preventScroll: true })
    input.setSelectionRange(at, end, saved.backward ? 'backward' : 'forward')
    start.current = at
    selection(input)
    // The parent restores the tab's scroll position after child layout effects.
    if (end > at)
      requestAnimationFrame(() => {
        if (input.isConnected && input.selectionStart === at && input.selectionEnd === end)
          revealTexPosition(input, at, true)
      })
  })
  function selection(input: HTMLTextAreaElement) {
    const { selectionStart: at, selectionEnd: end } = input
    start.current = at
    const span = view?.spans.find((s) => at >= s.start && end <= s.end)
    const tex = {
      name,
      offset: at,
      ...(end > at && { end, backward: input.selectionDirection === 'backward' }),
    }
    const cursor = texCursor(draft, tex, span)
    setRange(
      span && end > at
        ? { blockId: span.id, baseline: span.text, start: at - span.start, end: end - span.start }
        : undefined,
    )
    if (JSON.stringify(cursor) !== JSON.stringify(draft.cursor)) edit(writeTexPosition(draft.id, cursor))
  }
  useLayoutEffect(() => {
    const input = field.current!
    // Selection jumps from a reference or search can run during React's commit,
    // when its synthetic select handler hasn't seen the focus event.
    const capture = () => {
      if (input === document.activeElement) captureSelection.current(input)
    }
    input.addEventListener('select', capture)
    return () => input.removeEventListener('select', capture)
  }, [])
  return (
    <article className="manuscript tex" aria-label="LaTeX 文稿">
      <textarea
        className="tex-source"
        aria-label={file ? file.name + ' 源码' : 'LaTeX 源码'}
        data-file={file?.name}
        ref={field}
        rows={1}
        data-capture="文稿选区"
        value={value}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        onSelect={(e) => selection(e.currentTarget)}
        onBlur={(e) => selection(e.currentTarget)}
        onChange={(e) => {
          const input = e.currentTarget
          if (file)
            edit(
              writeTexFile(
                draft.id,
                file.name,
                file.text,
                input.value,
                start.current,
                input.selectionStart,
                notify,
              ),
            )
          else if (view)
            edit(writeSource(draft.id, view, input.value, start.current, input.selectionStart, notify))
          start.current = input.selectionStart
          setRange(undefined)
        }}
      />
    </article>
  )
}
