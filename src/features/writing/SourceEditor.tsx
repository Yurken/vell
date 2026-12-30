import { useLayoutEffect, useRef } from 'react'
import { currentDraft, type EditProject, type Project } from '../../shared/model'
import { writeDraft, writeSource, writeTexFile } from '../workspace/edits'
import type { TexFile } from '../../shared/model'
import type { PassageRange } from './passage'
import { sourceView } from './texWriter'
import { sourceEditors } from './focusPassage'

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
  const field = useRef<HTMLTextAreaElement>(null)
  const start = useRef(0)
  const initial = useRef(position)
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
  useLayoutEffect(() => {
    if (initial.current === undefined || document.querySelector('dialog[open]')) return
    const input = field.current!
    input.focus({ preventScroll: true })
    input.setSelectionRange(initial.current, initial.current)
  }, [])
  function selection(input: HTMLTextAreaElement) {
    const { selectionStart: at, selectionEnd: end } = input
    start.current = at
    if (!view) return
    const span = view.spans.find((s) => at >= s.start && end <= s.end)
    if (!span) return setRange(undefined)
    const offset = at - span.start
    const last = end - span.start
    setRange(last > offset ? { blockId: span.id, baseline: span.text, start: offset, end: last } : undefined)
    if (
      draft.cursor?.blockId !== span.id ||
      draft.cursor.offset !== offset ||
      draft.cursor.end !== (last > offset ? last : undefined)
    )
      edit(writeDraft(draft.id, { blockId: span.id, offset, end: last }))
  }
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
