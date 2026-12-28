import { useEffect, useMemo, useRef, useState } from 'react'
import { FileUp, Plus } from 'lucide-react'
import type { Note } from '../../shared/model'
import { Dialog, Title } from '../../shared/ui'
import { newNote } from '../workspace/shared'
import { noteTitle, searchNotes, type NotesProps } from './shared'
import { bindLink, indexNotes, keyOf } from './links'
import { NoteEditor } from './NoteEditor'
import { ChooseNote } from './NoteLinks'
import { NotesSidebar } from './NotesSidebar'
import { useMarkdownFiles } from './useMarkdownFiles'
import './notes.css'

export function Notes(props: NotesProps) {
  const { project, edit, noteId, setNoteId, notify, pick, prepare } = props
  const { notes, papers, noteFilter: filter = '' } = project
  const [deleting, setDeleting] = useState<Note>()
  const [created, setCreated] = useState<string>()
  const [link, setLink] = useState<{ title: string; targets: Note[] }>()
  const editor = useRef<HTMLDivElement>(null)
  const index = useMemo(() => indexNotes(notes), [notes])
  const matches = useMemo(() => searchNotes(notes, papers, filter, index), [notes, papers, filter, index])
  const active = notes.find((n) => n.id === noteId) ?? matches[0] ?? notes[0]
  useEffect(() => {
    if (active && noteId !== active.id) setNoteId(active.id)
  }, [noteId, active, setNoteId])
  function setFilter(value: string) {
    edit((p) => {
      p.noteFilter = value
    })
  }
  function scroll() {
    requestAnimationFrame(() => editor.current?.scrollIntoView({ block: 'nearest' }))
  }
  function select(id: string) {
    setCreated(undefined)
    setNoteId(id)
    scroll()
  }
  const files = useMarkdownFiles(props, select)
  function add() {
    const note = newNote('')
    edit((p) => {
      p.notes.unshift(note)
      p.noteFilter = ''
      p.noteId = note.id
    })
    setCreated(note.id)
    scroll()
  }
  function visit(target: Note) {
    if (target.id === active.id) return
    setCreated(undefined)
    pick({ title: noteTitle(target), tab: 'notes', category: '笔记', noteId: target.id })
    scroll()
  }
  function follow(title: string) {
    const targets = index.resolve(active, title)
    if (targets.length === 1) visit(targets[0])
    else setLink({ title, targets: targets.length ? targets : (index.byTitle.get(keyOf(title)) ?? []) })
  }
  function connect(target?: Note) {
    if (!link) return
    const selected = target ?? newNote('# ' + link.title + '\n\n')
    edit((p) => {
      if (!target) p.notes.unshift(selected)
      const note = p.notes.find((n) => n.id === active.id)
      if (note) bindLink(note, link.title, selected.id)
    })
    setLink(undefined)
    visit(selected)
    if (!target) setCreated(selected.id)
  }
  function confirmDelete(target: Note) {
    const position = notes.findIndex((n) => n.id === target.id)
    const adjacent = matches.find((n) => n.id !== target.id) ?? notes[position + 1] ?? notes[position - 1]
    edit((p) => {
      p.notes = p.notes.filter((n) => n.id !== target.id)
      p.noteId = adjacent?.id
      if (!p.notes.length) p.noteFilter = ''
    })
    setDeleting(undefined)
    notify('已删除笔记')
  }
  return (
    <div className="page nt-root">
      <Title
        actions={
          <>
            <input
              hidden
              multiple
              ref={files.input}
              type="file"
              aria-label="Markdown 文件"
              accept=".md,.markdown,.mdown"
              onChange={(e) => {
                void files.read(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
            <button className="btn" disabled={files.busy} onClick={() => files.input.current?.click()}>
              <FileUp />
              {files.busy ? '正在导入…' : '导入 Markdown'}
            </button>
            <button className="btn primary" onClick={add}>
              <Plus />
              新建笔记
            </button>
          </>
        }
      >
        笔记
      </Title>
      {!active ? (
        <div className="empty">暂无笔记</div>
      ) : (
        <div className="nt-layout">
          <NotesSidebar
            project={project}
            active={active}
            matches={matches}
            index={index}
            filter={filter}
            setFilter={setFilter}
            select={select}
            prepare={prepare}
          />
          <div ref={editor} className="nt-main">
            <NoteEditor
              {...props}
              key={active.id}
              note={active}
              focus={created === active.id}
              index={index}
              tag={(name) => setFilter('#' + name)}
              follow={follow}
              visit={visit}
              onDelete={() => setDeleting(active)}
            />
          </div>
        </div>
      )}
      {link &&
        (link.targets.length ? (
          <ChooseNote
            title={link.title}
            options={link.targets}
            choose={connect}
            close={() => setLink(undefined)}
          />
        ) : (
          <Dialog title="新建关联笔记？" onClose={() => setLink(undefined)}>
            <p className="cut">{link.title}</p>
            <div className="actions">
              <button className="btn" onClick={() => setLink(undefined)}>
                取消
              </button>
              <button className="btn primary" onClick={() => connect()}>
                新建并打开
              </button>
            </div>
          </Dialog>
        ))}
      {deleting && (
        <Dialog title="删除笔记？" onClose={() => setDeleting(undefined)}>
          <p className="cut">{noteTitle(deleting)}</p>
          <div className="actions">
            <button data-focus className="btn" onClick={() => setDeleting(undefined)}>
              取消
            </button>
            <button className="btn primary" onClick={() => confirmDelete(deleting)}>
              删除笔记
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
