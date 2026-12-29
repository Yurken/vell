import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileUp, LoaderCircle, Plus, Trash2 } from 'lucide-react'
import type { Note } from '../../shared/model'
import { Dialog, Title } from '../../shared/ui'
import { editFilter } from '../workspace/edits'
import { newNote } from '../workspace/shared'
import { noteTitle, searchNotes, type NotesProps } from './shared'
import { DeleteNote, DeletedNotes } from './NoteRecovery'
import { moveToTrash, recoverNote } from './recovery'
import { anchorAll, bindLink, boundId, indexNotes, keyOf } from './links'
import { NoteEditor } from './NoteEditor'
import { ChooseNote } from './NoteLinks'
import { NotesSidebar } from './NotesSidebar'
import { useMarkdownFiles } from './useMarkdownFiles'
import './notes.css'

export function Notes(props: NotesProps) {
  const { project, edit, noteId, setNoteId, notify, pick, prepare } = props
  const { notes, papers, noteFilter: filter = '' } = project
  const [trash, setTrash] = useState<{ target?: string }>()
  const [deleting, setDeleting] = useState<Note>()
  const [created, setCreated] = useState<string>()
  const [link, setLink] = useState<{ title: string; targets: Note[] }>()
  const editor = useRef<HTMLDivElement>(null)
  const index = useMemo(() => indexNotes(notes), [notes])
  const matches = useMemo(() => searchNotes(notes, papers, filter, index), [notes, papers, filter, index])
  const active = (noteId ? index.byId.get(noteId) : undefined) ?? matches[0] ?? notes[0]
  useEffect(() => {
    if (active && noteId !== active.id) setNoteId(active.id)
  }, [noteId, active, setNoteId])
  function setFilter(value: string) {
    edit(editFilter(value))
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
      anchorAll(p.notes, index)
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
    const id = boundId(active, title)
    if (id && project.deletedNotes?.some((entry) => entry.note.id === id)) {
      setTrash({ target: id })
      return
    }
    const targets = index.resolve(active, title)
    if (targets.length === 1) visit(targets[0])
    else setLink({ title, targets: targets.length ? targets : (index.byTitle.get(keyOf(title)) ?? []) })
  }
  function connect(target?: Note) {
    if (!link) return
    const selected = target ?? newNote('# ' + link.title + '\n\n')
    edit((p) => {
      if (!target) {
        anchorAll(p.notes, index)
        p.notes.unshift(selected)
      }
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
      moveToTrash(p, target.id, adjacent?.id)
    })
    setDeleting(undefined)
    notify('已移至已删除笔记')
  }
  function restore(id: string) {
    let recovered = false
    edit((p) => {
      recovered = recoverNote(p, id)
    })
    if (recovered) {
      setTrash(undefined)
      setCreated(undefined)
      notify('已恢复笔记')
      scroll()
    } else notify('原笔记已存在，未覆盖当前内容')
  }
  return (
    <div className="page nt-root">
      <Title
        actions={
          <>
            {!!project.deletedNotes?.length && (
              <ToolbarIcon label="已删除笔记" onClick={() => setTrash({})}>
                <Trash2 />
              </ToolbarIcon>
            )}
            <input
              hidden
              multiple
              ref={files.input}
              type="file"
              aria-label="Markdown 文件"
              accept=".md,.markdown,.mdown,.txt"
              onChange={(e) => {
                void files.read(Array.from(e.target.files ?? []))
                e.target.value = ''
              }}
            />
            <ToolbarIcon
              label={files.busy ? '正在导入…' : '导入 Markdown'}
              disabled={files.busy}
              aria-busy={files.busy}
              onClick={() => files.input.current?.click()}
            >
              {files.busy ? <LoaderCircle /> : <FileUp />}
            </ToolbarIcon>
            <ToolbarIcon label="新建笔记" onClick={add}>
              <Plus />
            </ToolbarIcon>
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
            key={project.id}
            edit={edit}
            project={project}
            active={active}
            matches={matches}
            index={index}
            filter={filter}
            setFilter={setFilter}
            select={select}
            prepare={prepare}
            onInsert={props.onInsert}
          />
          <div ref={editor} className="nt-main">
            <NoteEditor
              {...props}
              key={JSON.stringify([project.id, active.id])}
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
        <DeleteNote
          project={project}
          note={deleting}
          close={() => setDeleting(undefined)}
          confirm={() => confirmDelete(deleting)}
        />
      )}
      {trash && (
        <DeletedNotes
          project={project}
          target={trash.target}
          recover={restore}
          close={() => setTrash(undefined)}
        />
      )}
    </div>
  )
}
