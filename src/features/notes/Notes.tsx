import { useMemo, useRef, useState } from 'react'
import { Download, FilePenLine, Plus, Search, Trash2 } from 'lucide-react'
import type { EditProject, Note, Project, Source } from '../../shared/model'
import { Cite, Dialog, IconButton, Title } from '../../shared/ui'
import { download } from '../../shared/files'
import type { Insert } from '../writing/shared'
import { newNote } from '../workspace/shared'
import { noteTitle, searchNotes, noteMarkdown, previewBlocks } from './shared'
import './notes.css'

interface NotesProps {
  project: Project
  edit: EditProject
  openSource: (source: Source) => void
  onInsert: (item: Insert) => void
  noteId?: string
  setNoteId: (id: string | undefined) => void
  notify: (text: string) => void
}

function Preview({ text }: { text: string }) {
  return (
    <div className="nt-preview">
      {previewBlocks(text).map(({ kind, level, text }, i) => {
        switch (kind) {
          case 'heading':
            return (
              <div key={i} role="heading" aria-level={level}>
                {text}
              </div>
            )
          case 'list':
            return (
              <div className="nt-bullet" key={i}>
                {text}
              </div>
            )
          case 'quote':
            return <blockquote key={i}>{text}</blockquote>
          default:
            return <p key={i}>{text}</p>
        }
      })}
      {!text.trim() && <span className="muted">空白笔记</span>}
    </div>
  )
}

function NoteEditor({
  note,
  project,
  edit,
  openSource,
  onInsert,
  onDelete,
  focus,
}: Pick<NotesProps, 'project' | 'edit' | 'openSource' | 'onInsert'> & {
  note: Note
  onDelete: () => void
  focus: boolean
}) {
  const [preview, setPreview] = useState(false)
  const { text, source } = note
  const hasSource = !source || project.papers.some((paper) => paper.id === source.paperId)
  const exportNote = () =>
    download(noteTitle(note).slice(0, 60) + '.md', noteMarkdown(note, project.papers), 'text/markdown')
  return (
    <div className="nt-editor">
      <div className="row nt-tools">
        <div className="segments">
          <button aria-pressed={!preview} onClick={() => setPreview(false)}>
            编辑
          </button>
          <button aria-pressed={preview} onClick={() => setPreview(true)}>
            预览
          </button>
        </div>
        <span className="fill" />
        <IconButton label="导出 Markdown" onClick={exportNote}>
          <Download />
        </IconButton>
        <IconButton label="删除笔记" onClick={onDelete}>
          <Trash2 />
        </IconButton>
      </div>
      {preview ? (
        <Preview text={text} />
      ) : (
        <textarea
          className="nt-text"
          aria-label="笔记内容"
          autoFocus={focus}
          value={text}
          placeholder="记录想法…"
          onChange={(event) => {
            const value = event.target.value
            edit((p) => {
              const target = p.notes.find((n) => n.id === note.id)
              if (!target) return
              target.text = value
              target.modified = Date.now()
            })
          }}
        />
      )}
      {source && (
        <div className="nt-source">
          <Cite source={source} project={project} onOpen={openSource} />
          <details open={source.quote !== text}>
            <summary>原文</summary>
            <blockquote>{source.quote}</blockquote>
          </details>
        </div>
      )}
      <div className="nt-bottom row">
        <time className="muted fill" dateTime={new Date(note.modified).toISOString()}>
          {new Date(note.modified).toLocaleString('zh-CN', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </time>
        <button
          className="btn"
          disabled={!text.trim() || !hasSource}
          onClick={() => onInsert({ text, source })}
        >
          <FilePenLine />
          用于文稿
        </button>
      </div>
    </div>
  )
}

export function Notes({ project, edit, openSource, onInsert, noteId, setNoteId, notify }: NotesProps) {
  const [filter, setFilter] = useState('')
  const [deleting, setDeleting] = useState<Note>()
  const [created, setCreated] = useState<string>()
  const editor = useRef<HTMLDivElement>(null)
  const { notes, papers } = project
  const matches = useMemo(() => searchNotes(notes, papers, filter), [notes, papers, filter])
  const paperNames = useMemo(() => new Map(papers.map((p) => [p.id, p.title])), [papers])
  const active = notes.find((n) => n.id === noteId) ?? notes[0]
  function select(id: string) {
    setNoteId(id)
    requestAnimationFrame(() => editor.current?.scrollIntoView({ block: 'nearest' }))
  }
  function add() {
    const note = newNote('')
    edit((p) => {
      p.notes.unshift(note)
    })
    setFilter('')
    setCreated(note.id)
    select(note.id)
  }
  function confirmDelete(target: Note) {
    const position = notes.indexOf(target)
    const adjacent = matches.find((n) => n.id !== target.id) ?? notes[position + 1] ?? notes[position - 1]
    edit((p) => {
      p.notes = p.notes.filter((n) => n.id !== target.id)
    })
    setNoteId(adjacent?.id)
    setDeleting(undefined)
    notify('已删除笔记')
  }
  return (
    <div className="page nt-root">
      <Title
        actions={
          <button className="btn primary" onClick={add}>
            <Plus />
            新建笔记
          </button>
        }
      >
        笔记
      </Title>
      {!active ? (
        <div className="empty">暂无笔记</div>
      ) : (
        <div className="nt-layout">
          <div className="nt-sidebar">
            <label className="row nt-search">
              <Search aria-hidden />
              <input
                type="search"
                className="field"
                aria-label="搜索笔记"
                placeholder="搜索笔记或来源"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
            <div className="nt-list">
              {!matches.length && <div className="muted">未找到笔记</div>}
              {matches.map((note) => (
                <button
                  key={note.id}
                  className="nt-item"
                  aria-current={note.id === active.id ? 'true' : undefined}
                  onClick={() => {
                    setCreated(undefined)
                    select(note.id)
                  }}
                >
                  <span className="cut">{noteTitle(note)}</span>
                  {note.source && (
                    <span className="cut muted">
                      {paperNames.get(note.source.paperId) ?? '缺少文献'} · 第 {note.source.page} 页
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
          <div ref={editor} className="nt-main">
            <NoteEditor
              key={active.id}
              note={active}
              focus={created === active.id}
              project={project}
              edit={edit}
              openSource={openSource}
              onInsert={onInsert}
              onDelete={() => setDeleting(active)}
            />
          </div>
        </div>
      )}
      {deleting && (
        <Dialog title="删除笔记？" onClose={() => setDeleting(undefined)}>
          <div className="stack">
            <p className="cut">{noteTitle(deleting)}</p>
            <div className="actions">
              <button data-focus className="btn" onClick={() => setDeleting(undefined)}>
                取消
              </button>
              <button className="btn primary" onClick={() => confirmDelete(deleting)}>
                删除笔记
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
