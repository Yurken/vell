import { ToolbarIcon } from '../../shared/ToolbarButton'
import { AnnotationNotice } from '../annotations/AnnotationNotice'
import { SourceCellAction } from '../library/SourceCellAction'
import { useMarkdownEditor } from './useMarkdownEditor'
import { writeNoteTitle } from '../workspace/edits'
import { lazy, Suspense, useRef, useState, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { CodeXml, FilePenLine, GitFork, History, Link2, MessageSquare, Quote, Trash2 } from 'lucide-react'
import { NotePremises } from './NotePremises'
import { notePayload } from './recovery'
import { maxNoteTitle, type Note } from '../../shared/model'
import type { NoteIndex } from './links'
import { Figure } from '../writing/Figure'
import { WebCitation } from '../web/WebCitation'
import { toAssistant, type NoteAction, type NotesProps } from './shared'
import { Relations, ChooseNote } from './NoteLinks'

const NoteUses = lazy(() => import('./NoteUses'))
type Props = NotesProps & {
  note: Note
  index: NoteIndex
  tag: (name: string) => void
  follow: (title: string) => void
  visit: (target: Note) => void
  onAction: NoteAction
  focus: boolean
  tools: HTMLDivElement | null
}

export function NoteEditor({
  note,
  noteTarget,
  consumedNoteTarget,
  tools,
  project,
  edit,
  notify,
  openSource,
  onInsert,
  onAction,
  pick,
  focus,
  prepare,
  index,
  follow,
  visit,
  tag,
}: Props) {
  const [figure, showFigure] = useState(false)
  const [sourceMode, setSourceMode] = useState(false)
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
  const originalTitle = useRef('')
  const titleChanged = useRef(false)
  const [inserting, setInserting] = useState(false)
  const { host, insertLink } = useMarkdownEditor({
    noteTarget,
    consumedNoteTarget,
    project,
    note,
    index,
    edit,
    focus,
    sourceMode,
    tag,
    follow,
    notify,
  })
  const { text, source } = note
  const hasSource = !source || project.papers.some((paper) => paper.id === source.paperId)
  return (
    <div className="nt-editor">
      {tools &&
        createPortal(
          <>
            <ToolbarIcon
              label="查看源码"
              title={sourceMode ? '返回实时排版' : '查看源码'}
              aria-pressed={sourceMode}
              className={sourceMode ? 'on' : undefined}
              onClick={() => setSourceMode(!sourceMode)}
            >
              <CodeXml />
            </ToolbarIcon>
            {project.notes.length > 1 && (
              <ToolbarIcon label="插入笔记链接" onClick={() => setInserting(true)}>
                <Link2 />
              </ToolbarIcon>
            )}
            {uses && (
              <ToolbarIcon label="稿件引用" onClick={() => showUsage(true)}>
                <Quote />
              </ToolbarIcon>
            )}
            <ToolbarIcon label="笔记版本" onClick={() => onAction('history', note)}>
              <History />
            </ToolbarIcon>
            <ToolbarIcon label="删除笔记" onClick={() => onAction('delete', note)}>
              <Trash2 />
            </ToolbarIcon>
          </>,
          tools,
        )}
      {inserting && (
        <ChooseNote
          options={project.notes.filter((n) => n.id !== note.id)}
          choose={(other) => {
            insertLink(other)
            setInserting(false)
          }}
          close={() => setInserting(false)}
        />
      )}
      <input
        className="nt-title"
        aria-label="笔记标题"
        placeholder="笔记标题"
        maxLength={maxNoteTitle}
        value={note.title ?? ''}
        onFocus={(e) => {
          originalTitle.current = e.currentTarget.value
          titleChanged.current = false
        }}
        onChange={(e) => {
          // Anchor once per edit, so partially typed titles never capture a link.
          edit(writeNoteTitle(note.id, e.currentTarget.value, titleChanged.current ? undefined : index))
          titleChanged.current = true
        }}
        onBlur={(e) => {
          const title = e.currentTarget.value
          if (title !== title.trim()) edit(writeNoteTitle(note.id, title.trim()))
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            e.currentTarget.blur()
            if (titleChanged.current) edit(writeNoteTitle(note.id, originalTitle.current))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            host.current?.editorView?.focus()
          }
        }}
      />
      <div ref={host} className="nt-text" />
      <div className="nt-context scroller">
        {note.web && <WebCitation source={note.web} />}
        {source && (
          <div className="nt-source">
            <NotePremises note={note} project={project} edit={edit} openSource={openSource} />
            {note.annotation && <AnnotationNotice record={note} project={project} edit={edit} />}
            {source.rect && !source.textRegion && hasSource && (
              <>
                <button className="ghost" aria-expanded={figure} onClick={() => showFigure(!figure)}>
                  {figure ? '收起原图' : '查看原图'}
                </button>
                {figure && <Figure source={source} />}
              </>
            )}
            {!note.premises?.length && (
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
            )}
          </div>
        )}
        <Relations note={note} index={index} follow={follow} visit={visit} tag={tag} />
      </div>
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
          label="整理笔记"
          disabled={!text.trim() && !source?.quote.trim()}
          onClick={() => prepare(toAssistant([note]))}
        >
          <MessageSquare />
        </ToolbarIcon>
        <ToolbarIcon label="加入思维导图" onClick={() => onAction('map', note)}>
          <GitFork />
        </ToolbarIcon>
        {source && <SourceCellAction iconOnly project={project} edit={edit} source={source} note={note} />}
        <ToolbarIcon
          label="用于文稿"
          disabled={!text.trim() || !hasSource}
          onClick={() => onInsert(notePayload([note]))}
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
    </div>
  )
}
