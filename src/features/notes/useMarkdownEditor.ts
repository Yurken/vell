import { useLayoutEffect, useRef } from 'react'
import { Annotation, Compartment, Text, Transaction, type Extension } from '@codemirror/state'
import { EditorView, keymap, placeholder, type Command } from '@codemirror/view'
import { history, historyKeymap, standardKeymap } from '@codemirror/commands'
import { useLatest } from '../../shared/useLatest'
import type { Note } from '../../shared/model'
import { publicAddress } from '../web/address'
import { openResource } from '../tools/useTools'
import { editNoteView, writeNote } from '../workspace/edits'
import { linkFor, type NoteIndex } from './links'
import { savedView } from './noteView'
import { useViewScroll } from './useNotePosition'
import { markdownEdit } from './markdownEdit'
import { liveMarkdown } from './liveMarkdown'
import { liveBlocks } from './liveBlocks'
import { noteLanguage } from './noteLanguage'
import type { NotesProps } from './shared'

type Props = Pick<NotesProps, 'project' | 'edit' | 'notify' | 'noteTarget' | 'consumedNoteTarget'> & {
  note: Note
  index: NoteIndex
  focus: boolean
  sourceMode: boolean
  tag: (name: string) => void
  follow: (title: string) => void
}

export type MarkdownHost = HTMLDivElement & { editorView?: EditorView }

const binding = Annotation.define<{ title: string; id: string }>()
const external = Annotation.define<boolean>()
const mode = new Compartment()
function display(source: boolean): Extension {
  return source
    ? EditorView.editorAttributes.of({ class: 'nt-source-mode' })
    : [EditorView.editorAttributes.of({ class: 'nt-live' }), liveMarkdown, liveBlocks]
}

// Change just the edited range so undo, IME and the syntax tree keep the surrounding document.
function format(action: Parameters<typeof markdownEdit>[3]): Command {
  return (view) => {
    if (view.composing) return false
    const range = view.state.selection.main
    const doc = view.state.doc
    if (action === 'continue' && (!range.empty || range.head !== doc.lineAt(range.head).to)) return false
    const text = doc.toString()
    const result = markdownEdit(text, range.from, range.to, action)
    if (!result) return false
    const { text: next, start, end } = result
    let from = Math.min(start, range.from)
    while (from && next[from - 1] !== text[from - 1]) from--
    let tail = Math.min(next.length - end, text.length - range.to)
    while (tail && next[next.length - tail] !== text[text.length - tail]) tail--
    view.dispatch({
      changes: { from, to: text.length - tail, insert: next.slice(from, next.length - tail) },
      selection: range.head < range.anchor ? { anchor: end, head: start } : { anchor: start, head: end },
      scrollIntoView: true,
      userEvent: 'input.markdown',
    })
    return true
  }
}

const keys = keymap.of([
  { key: 'Mod-b', run: format('bold') },
  { key: 'Mod-i', run: format('italic') },
  { key: 'Mod-e', run: format('code') },
  { key: 'Enter', run: format('continue') },
  ...historyKeymap,
  ...standardKeymap,
])

function position(view: EditorView) {
  const { from, to, anchor, head } = view.state.selection.main
  return { start: from, end: to, backward: head < anchor, top: view.scrollDOM.scrollTop }
}

function noteLink(event: MouseEvent) {
  return event.target instanceof Element
    ? event.target.closest<HTMLElement>('[data-note-title],[data-note-tag],[data-note-url]')
    : null
}

// CodeMirror first measures virtual lines with an estimated height. Apply the saved
// offset after the editor has measured the actual fonts and the target viewport.
function restoreScroll(view: EditorView, top: number) {
  view.scrollDOM.scrollTop = top
  view.requestMeasure({
    read: () =>
      queueMicrotask(() => {
        // CodeMirror adjusts the anchor after running its measure callbacks.
        if (view.dom.isConnected) view.scrollDOM.scrollTop = top
      }),
  })
}

export function useMarkdownEditor(props: Props) {
  const host = useRef<MarkdownHost>(null)
  const { project, note, edit, sourceMode } = props
  const saved = savedView(project, note)
  const scroll = useViewScroll(note, edit)
  const latest = useLatest({ ...props, saved, scroll })
  useLayoutEffect(() => {
    const parent = host.current!
    const initial = latest.current
    const { start, end, backward, top } = initial.saved
    const doc = Text.of(initial.note.text.split(/\r\n?|\n/))
    const selection = {
      anchor: Math.min(doc.length, backward ? end : start),
      head: Math.min(doc.length, backward ? start : end),
    }
    let checkpoint = 0
    const view = new EditorView({
      parent,
      doc,
      selection,
      extensions: [
        noteLanguage,
        mode.of(display(initial.sourceMode)),
        EditorView.lineWrapping,
        placeholder('用 Markdown 记录想法…'),
        EditorView.contentAttributes.of({
          'aria-label': '笔记内容',
          'aria-multiline': 'true',
          'data-capture': '笔记选区',
          spellcheck: 'false',
          autocapitalize: 'off',
          autocorrect: 'off',
        }),
        history(),
        keys,
        EditorView.domEventHandlers({
          blur() {
            checkpoint = 0
          },
          scroll(_, editor) {
            const { scroll, saved } = latest.current
            const top = editor.scrollDOM.scrollTop
            scroll({ top }, top === saved.top)
          },
          mousedown(event) {
            // Focusing the line before click would expand the markup beneath the pointer.
            if (event.button !== 0 || event.shiftKey || !noteLink(event)) return
            event.preventDefault()
            return true
          },
          click(event) {
            if (latest.current.sourceMode || event.shiftKey) return
            const target = noteLink(event)
            if (!target) return
            const { noteTitle, noteTag, noteUrl } = target.dataset
            const { follow, tag, notify } = latest.current
            if (noteTitle) follow(noteTitle)
            else if (noteTag) tag(noteTag)
            else if (noteUrl && publicAddress(noteUrl))
              void openResource(noteUrl).catch(() => notify('无法打开链接。'))
            return true
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.transactions.some((tr) => tr.annotation(external))) return
          const { edit, note, index, saved } = latest.current
          if (update.docChanged) {
            const text = update.state.doc.toString()
            const now = Date.now()
            const link = update.transactions.find((tr) => tr.annotation(binding))?.annotation(binding)
            const replace = update.transactions.some(
              (tr) =>
                tr.isUserEvent('input.paste') ||
                tr.isUserEvent('delete.cut') ||
                tr.isUserEvent('input.markdown'),
            )
            const keep = !checkpoint || now - checkpoint >= 60_000 || !text.trim() || !!link || replace
            if (keep) checkpoint = now
            edit(writeNote(note.id, text, index, keep, link, position(update.view)))
          } else if (update.selectionSet) {
            const next = position(update.view)
            if (saved.start !== next.start || saved.end !== next.end || !!saved.backward !== next.backward)
              edit(editNoteView(note.id, note.modified, next))
          }
        }),
      ],
    })
    parent.editorView = view
    if (initial.focus && !document.querySelector('dialog[open]')) view.focus()
    if (top && initial.noteTarget?.id !== initial.note.id) restoreScroll(view, top)
    return () => {
      delete parent.editorView
      view.destroy()
    }
  }, [latest, note.id])

  // Changes from version recovery or another view must not echo back into project history.
  useLayoutEffect(() => {
    const view = host.current?.editorView
    if (!view || view.state.doc.toString() === note.text.replace(/\r\n?/g, '\n')) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: note.text },
      selection: { anchor: 0 },
      annotations: [external.of(true), Transaction.addToHistory.of(false)],
    })
    view.scrollDOM.scrollTop = 0
  }, [note.text])

  const { noteTarget, consumedNoteTarget } = props
  useLayoutEffect(() => {
    if (!noteTarget) return
    const view = host.current?.editorView
    const { id, start, quote } = noteTarget
    consumedNoteTarget?.()
    if (!view || id !== note.id || !quote || !note.text.startsWith(quote, start)) return
    // CodeMirror treats a CRLF pair as one character. Project ranges refer
    // to the unmodified source string, including its original line endings.
    const anchor = note.text.slice(0, start).replace(/\r\n/g, '\n').length
    const head = anchor + quote.replace(/\r\n/g, '\n').length
    view.dispatch({
      selection: { anchor, head },
      effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
    })
    if (!document.querySelector('dialog[open]')) view.focus()
  }, [noteTarget, consumedNoteTarget, note.id, note.text])

  useLayoutEffect(() => {
    const view = host.current?.editorView
    if (!view || view.dom.classList.contains('nt-source-mode') === sourceMode) return
    const top = view.scrollDOM.scrollTop
    view.dispatch({ effects: mode.reconfigure(display(sourceMode)) })
    view.focus()
    restoreScroll(view, top)
  }, [sourceMode])

  function insertLink(other: Note) {
    const view = host.current?.editorView
    if (!view) return
    const { title, markup } = linkFor(note, other)
    const { from, to } = view.state.selection.main
    view.dispatch({
      changes: { from, to, insert: markup },
      selection: { anchor: from + markup.length },
      annotations: binding.of({ title, id: other.id }),
      scrollIntoView: true,
    })
    requestAnimationFrame(() => {
      if (view.dom.isConnected && !document.querySelector('dialog[open]')) view.focus()
    })
  }
  return { host, insertLink }
}
