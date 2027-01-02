import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArchiveRestore, FileUp, ListChecks, LoaderCircle, Plus, Search, X } from 'lucide-react'
import type { Note } from '../../shared/model'
import { Title } from '../../shared/ui'
import { editFilter } from '../workspace/edits'
import { newNote } from '../workspace/shared'
import { AddToMindMap } from '../mindmap/AddToMindMap'
import { noteTitle, searchNotes, type NotesProps, type NoteAction } from './shared'
import { NoteHistory } from './NoteHistory'
import { DeleteNote, DeletedNotes } from './NoteRecovery'
import { impact, duplicateNote, moveToTrash, recoverNote } from './recovery'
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
  const [dialog, setDialog] = useState<{ kind: 'delete' | 'history' | 'map'; id: string }>()
  const [removed, setRemoved] = useState<string>()
  const [created, setCreated] = useState<string>()
  const [link, setLink] = useState<{ from: string; title: string; targets: Note[] }>()
  const [chosen, setChosen] = useState<Set<string>>()
  const [searching, setSearching] = useState(false)
  const [tools, setTools] = useState<HTMLDivElement | null>(null)
  const searchButton = useId()
  const editor = useRef<HTMLDivElement>(null)
  const index = useMemo(() => indexNotes(notes), [notes])
  const tag = filter.startsWith('#') && index.tagCounts.has(filter.slice(1)) ? filter.slice(1) : ''
  // Restored text filters must stay visible. A selected tag already has its own control.
  const searchOpen = searching || (!!filter && !tag)
  const matches = useMemo(() => {
    const found = searchNotes(notes, papers, filter, index)
    return found.some((n) => n.pinned)
      ? [...found.filter((n) => n.pinned), ...found.filter((n) => !n.pinned)]
      : found
  }, [notes, papers, filter, index])
  const target = dialog && index.byId.get(dialog.id)
  const closeDialog = () => setDialog(undefined)
  const active = (noteId ? index.byId.get(noteId) : undefined) ?? matches[0] ?? notes[0]
  useEffect(() => {
    if (active && noteId !== active.id) setNoteId(active.id)
  }, [noteId, active, setNoteId])
  function setFilter(value: string) {
    edit(editFilter(value))
  }
  function closeSearch() {
    if (filter) setFilter('')
    setSearching(false)
    document.getElementById(searchButton)?.focus({ preventScroll: true })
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
  const onAction: NoteAction = (action, note) => {
    if (action === 'source') {
      if (note.source) props.openSource(note.source)
    } else if (action === 'duplicate') {
      edit((p) => duplicateNote(p, note.id))
      setCreated(undefined)
      scroll()
    } else if (
      action === 'delete' &&
      !Object.values(impact(project, note, index)).some((items) => items.length)
    ) {
      confirmDelete(note)
    } else setDialog({ kind: action, id: note.id })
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
    else
      setLink({
        from: active.id,
        title,
        targets: targets.length ? targets : (index.byTitle.get(keyOf(title)) ?? []),
      })
  }
  function connect(target?: Note) {
    if (!link || link.from !== active.id) return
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
    if (notes.length === 1) {
      setChosen(undefined)
      setSearching(false)
    }
    closeDialog()
    setRemoved(target.id)
  }
  function restore(id: string) {
    let recovered = false
    edit((p) => {
      recovered = recoverNote(p, id)
    })
    if (recovered) {
      setTrash(undefined)
      setCreated(undefined)
      setRemoved(undefined)
      scroll()
    } else notify('原笔记已存在，未覆盖当前内容')
  }
  return (
    <div className="page nt-root">
      <Title
        actions={
          <>
            {active && <div className="row nt-tools" ref={setTools} />}
            {!!project.deletedNotes?.length && (
              <ToolbarIcon label="已删除笔记" onClick={() => setTrash({})}>
                <ArchiveRestore />
              </ToolbarIcon>
            )}
            {(notes.length > 1 || chosen) && (
              <ToolbarIcon
                label={chosen ? '退出多选' : '多选笔记'}
                onClick={() => setChosen(chosen ? undefined : new Set())}
              >
                {chosen ? <X /> : <ListChecks />}
              </ToolbarIcon>
            )}
            <ToolbarIcon
              id={searchButton}
              label={searchOpen ? '收起搜索' : '搜索笔记'}
              className={searchOpen ? 'on' : undefined}
              aria-expanded={searchOpen}
              disabled={!active}
              onClick={() => (searchOpen ? closeSearch() : setSearching(true))}
            >
              <Search />
            </ToolbarIcon>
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
      {removed && project.deletedNotes?.some(({ note }) => note.id === removed) && (
        <div className="row nt-undo" role="status">
          <span className="muted fill">已移至已删除笔记</span>
          <button className="link" onClick={() => restore(removed)}>
            撤销删除
          </button>
          <ToolbarIcon label="收起删除提示" onClick={() => setRemoved(undefined)}>
            <X />
          </ToolbarIcon>
        </div>
      )}
      {!active ? (
        <div className="empty">暂无笔记</div>
      ) : (
        <div className="nt-layout">
          <div className="nt-sidebar">
            {searchOpen && (
              <input
                type="search"
                className="field nt-search"
                aria-label="搜索笔记"
                placeholder="搜索笔记或来源"
                autoFocus={searching}
                value={filter}
                onFocus={() => setSearching(true)}
                onChange={(e) => setFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  e.stopPropagation()
                  closeSearch()
                }}
              />
            )}
            <NotesSidebar
              edit={edit}
              project={project}
              active={active}
              matches={matches}
              index={index}
              filter={filter}
              tag={tag}
              setFilter={setFilter}
              chosen={chosen}
              setChosen={setChosen}
              select={select}
              prepare={prepare}
              onInsert={props.onInsert}
              onAction={onAction}
            />
          </div>
          <div ref={editor} className="nt-main">
            {link?.from === active.id &&
              (link.targets.length ? (
                <ChooseNote
                  title={link.title}
                  options={link.targets}
                  choose={connect}
                  close={() => setLink(undefined)}
                />
              ) : (
                <div
                  className="row nt-link-create"
                  role="group"
                  aria-label="新建关联笔记"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      e.stopPropagation()
                      setLink(undefined)
                    }
                  }}
                >
                  <span className="cut fill">{link.title}</span>
                  <button className="btn" onClick={() => setLink(undefined)}>
                    取消
                  </button>
                  <button autoFocus className="btn primary" onClick={() => connect()}>
                    新建并打开
                  </button>
                </div>
              ))}
            <NoteEditor
              {...props}
              key={JSON.stringify([project.id, active.id])}
              note={active}
              tools={tools}
              focus={created === active.id}
              index={index}
              tag={(name) => setFilter('#' + name)}
              follow={follow}
              visit={visit}
              onAction={onAction}
            />
          </div>
        </div>
      )}
      {target && dialog?.kind === 'map' && (
        <AddToMindMap
          project={project}
          edit={edit}
          note={target}
          onClose={closeDialog}
          onAdded={(hit) => {
            closeDialog()
            pick(hit)
          }}
        />
      )}
      {target && dialog?.kind === 'history' && (
        <NoteHistory note={target} edit={edit} notify={notify} close={closeDialog} />
      )}
      {target && dialog?.kind === 'delete' && (
        <DeleteNote
          project={project}
          note={target}
          close={closeDialog}
          confirm={() => confirmDelete(target)}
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
