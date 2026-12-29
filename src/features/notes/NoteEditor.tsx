import { ToolbarIcon } from '../../shared/ToolbarButton'
import { AnnotationNotice } from '../annotations/AnnotationNotice'
import { SourceCellAction } from '../library/SourceCellAction'
import { useNotePosition } from './useNotePosition'
import { positionOf, type ViewFields } from './noteView'
import { writeNote } from '../workspace/edits'
import { lazy, Suspense, useRef, useState, useMemo } from 'react'
import { Download, FilePenLine, History, Link2, MessageSquare, Quote, Trash2 } from 'lucide-react'
import { Cite } from '../../shared/ui'
import { download } from '../../shared/files'
import type { Note } from '../../shared/model'
import { linkFor, type NoteIndex } from './links'
import { NoteHistory } from './NoteHistory'
import { Figure } from '../writing/Figure'
import { WebCitation } from '../web/WebCitation'
import { noteMarkdown, noteTitle, toAssistant, type NotesProps } from './shared'
import { Preview, Relations, ChooseNote } from './NoteLinks'
import { baseName } from './markdown'

const NoteUses = lazy(() => import('./NoteUses'))
type Props = NotesProps & {
  note: Note
  index: NoteIndex
  tag: (name: string) => void
  follow: (title: string) => void
  visit: (target: Note) => void
  onDelete: () => void
  focus: boolean
}

export function NoteEditor({
  note,
  project,
  edit,
  notify,
  openSource,
  onInsert,
  onDelete,
  pick,
  focus,
  prepare,
  index,
  follow,
  visit,
  tag,
}: Props) {
  const [figure, showFigure] = useState(false)
  const [preview, setPreview] = useState(false)
  const [usage, showUsage] = useState(false)
  const uses = useMemo(
    () =>
      project.drafts.some(
        (d) =>
          d.blocks.some((b) => b.noteId === note.id) ||
          d.versions.some((v) => v.blocks.some((b) => b.noteId === note.id)),
      ) || project.submissions.some((s) => s.snapshot?.blocks.some((b) => b.noteId === note.id)),
    [project.drafts, project.submissions, note.id],
  )
  const [history, setHistory] = useState(false)
  const checkpoint = useRef(0)
  const [inserting, setInserting] = useState(false)
  const { area, rendered, cursor, remember, capturePreview, scrollPreview, scrollText } = useNotePosition(
    project,
    note,
    edit,
    preview,
    focus,
  )
  const { text, source } = note
  const hasSource = !source || project.papers.some((paper) => paper.id === source.paperId)
  const exportNote = () =>
    download(
      (baseName(note.fileName) || noteTitle(note)).slice(0, 60) + '.md',
      noteMarkdown(note, project.papers),
      'text/markdown',
    )
  function change(value: string, position: ViewFields, binding?: { title: string; id: string }) {
    const now = Date.now()
    const keep = !checkpoint.current || now - checkpoint.current >= 60_000 || !value.trim() || !!binding
    if (keep) checkpoint.current = now
    edit(writeNote(note.id, value, index, keep, binding, position))
  }
  function insertLink(other: Note) {
    const { start, end } = cursor.current ?? { start: text.length, end: text.length }
    const { title, markup: link } = linkFor(note, other)
    const caret = start + link.length
    change(
      text.slice(0, start) + link + text.slice(end),
      { start: caret, end: caret, top: area.current?.scrollTop ?? 0 },
      { title, id: other.id },
    )
    setInserting(false)
    requestAnimationFrame(() => {
      if (
        document.querySelector('dialog[open]') ||
        document.activeElement?.matches('textarea:not(.nt-text),input,select,[contenteditable]')
      )
        return
      area.current?.focus({ preventScroll: true })
      area.current?.setSelectionRange(start + link.length, start + link.length)
    })
  }
  return (
    <div className="nt-editor">
      <div className="row nt-tools">
        <div className="segments">
          <button
            aria-pressed={!preview}
            onClick={() => {
              capturePreview()
              setPreview(false)
            }}
          >
            编辑
          </button>
          <button aria-pressed={preview} onClick={() => setPreview(true)}>
            预览
          </button>
        </div>
        <span className="fill" />
        {!preview && project.notes.length > 1 && (
          <ToolbarIcon label="插入笔记链接" onClick={() => setInserting(true)}>
            <Link2 />
          </ToolbarIcon>
        )}
        {uses && (
          <ToolbarIcon label="稿件引用" onClick={() => showUsage(true)}>
            <Quote />
          </ToolbarIcon>
        )}
        <ToolbarIcon label="笔记版本" onClick={() => setHistory(true)}>
          <History />
        </ToolbarIcon>
        <ToolbarIcon label="导出 Markdown" onClick={exportNote}>
          <Download />
        </ToolbarIcon>
        <ToolbarIcon label="删除笔记" onClick={onDelete}>
          <Trash2 />
        </ToolbarIcon>
      </div>
      {preview ? (
        <Preview text={text} follow={follow} tag={tag} viewport={rendered} scroll={scrollPreview} />
      ) : (
        <textarea
          ref={area}
          className="nt-text"
          data-capture="笔记选区"
          aria-label="笔记内容"
          onSelect={(event) => remember(event.currentTarget)}
          onScroll={(event) => scrollText(event.currentTarget.scrollTop)}
          value={text}
          placeholder="记录想法…"
          onBlur={(event) => {
            checkpoint.current = 0
            remember(event.currentTarget)
          }}
          onBeforeInput={(e) => {
            const target = e.currentTarget
            if (!target.selectionStart && target.selectionEnd === target.value.length) checkpoint.current = 0
          }}
          onChange={(event) => {
            const { inputType, data } = event.nativeEvent as InputEvent
            if (
              inputType === 'insertFromPaste' ||
              inputType === 'deleteByCut' ||
              inputType === 'insertReplacementText' ||
              (data && data.length > 1 && text.length + data.length > event.target.value.length)
            )
              checkpoint.current = 0
            change(event.target.value, positionOf(event.currentTarget))
          }}
        />
      )}
      {note.web && <WebCitation source={note.web} />}
      {source && (
        <div className="nt-source">
          <Cite source={source} project={project} onOpen={openSource} />
          {note.annotation && <AnnotationNotice record={note} project={project} edit={edit} />}
          {source.rect && !source.textRegion && hasSource && (
            <>
              <button className="ghost" aria-expanded={figure} onClick={() => showFigure(!figure)}>
                {figure ? '收起原图' : '查看原图'}
              </button>
              {figure && <Figure source={source} />}
            </>
          )}
          <details open={source.quote !== text}>
            <summary>原文</summary>
            <blockquote>
              {source.quote ||
                (source.textRegion
                  ? '文字标注'
                  : source.rect
                    ? '原文框选 · 第 ' + source.page + ' 页'
                    : '仅记录页码')}
            </blockquote>
          </details>
        </div>
      )}
      <Relations note={note} index={index} follow={follow} visit={visit} tag={tag} />
      <div className="nt-bottom row">
        <time className="muted fill" dateTime={new Date(note.modified).toISOString()}>
          {new Date(note.modified).toLocaleString('zh-CN', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </time>
        <ToolbarIcon
          label="询问 Vell"
          disabled={!text.trim() && !source?.quote.trim()}
          onClick={() => prepare(toAssistant([note]))}
        >
          <MessageSquare />
        </ToolbarIcon>
        {source && <SourceCellAction iconOnly project={project} edit={edit} source={source} note={note} />}
        <ToolbarIcon
          label="用于文稿"
          disabled={!text.trim() || !hasSource}
          onClick={() => onInsert({ text, source, noteId: note.id })}
        >
          <FilePenLine />
        </ToolbarIcon>
      </div>
      {usage && (
        <Suspense fallback={null}>
          <NoteUses
            note={note}
            project={project}
            edit={edit}
            pick={pick}
            notify={notify}
            close={() => showUsage(false)}
          />
        </Suspense>
      )}
      {history && <NoteHistory note={note} edit={edit} notify={notify} close={() => setHistory(false)} />}
      {inserting && (
        <ChooseNote
          options={project.notes.filter((n) => n.id !== note.id)}
          choose={insertLink}
          close={() => setInserting(false)}
        />
      )}
    </div>
  )
}
