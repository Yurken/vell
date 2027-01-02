import { download } from '../../shared/files'
import { safeName } from '../tools/shared'
import { baseName } from './markdown'
import { useListPosition } from './useNotePosition'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Pin } from 'lucide-react'
import { maxNoteTitle, type Note, type Prepare, type Project } from '../../shared/model'
import { writeNoteTitle } from '../workspace/edits'
import { menuEvents, type MenuAnchor } from '../../shared/ContextMenu'
import { NoteMenu } from './NoteMenu'
import { description, keyOf, type NoteIndex } from './links'
import { noteTitle, noteMarkdown, toAssistant, type NoteAction, type NotesProps } from './shared'
import { pickedNotes, notePayload } from './recovery'

type Props = {
  project: Project
  edit: NotesProps['edit']
  active: Note
  matches: Note[]
  index: NoteIndex
  filter: string
  tag: string
  setFilter: (value: string) => void
  chosen?: Set<string>
  setChosen: (value?: Set<string>) => void
  select: (id: string) => void
  prepare: Prepare
  onInsert: NotesProps['onInsert']
  onAction: NoteAction
}
export function NotesSidebar({
  project,
  edit,
  active,
  matches,
  index,
  filter,
  tag,
  setFilter,
  chosen,
  setChosen,
  select,
  prepare,
  onInsert,
  onAction,
}: Props) {
  const [menu, setMenu] = useState<MenuAnchor>()
  const closeMenu = useCallback(() => setMenu(undefined), [])
  const target = menu && index.byId.get(menu.id)
  const [renaming, setRenaming] = useState<string>()
  const { list, save } = useListPosition(project, active, edit, filter)
  const selector = useRef(select)
  useLayoutEffect(() => {
    selector.current = select
  }, [select])
  const paperNames = useMemo(() => new Map(project.papers.map((p) => [p.id, p.title])), [project.papers])
  const picked = chosen ? pickedNotes(project, chosen) : []
  const visible = useMemo(() => {
    const order = new Map(
      Array.from(chosen ?? [])
        .filter((id) => index.byId.has(id))
        .map((id, i) => [id, i + 1]),
    )
    return matches.map((note) => {
      const title = noteTitle(note)
      const duplicate = (index.byTitle.get(keyOf(title))?.length ?? 0) > 1
      return (
        <div className="row nt-record" key={note.id}>
          {chosen && (
            <input
              type="checkbox"
              checked={chosen.has(note.id)}
              disabled={!chosen.has(note.id) && !note.text.trim() && !note.source?.quote.trim()}
              aria-label={'选择笔记 · ' + title}
              onChange={(e) => {
                const next = new Set(chosen)
                if (e.target.checked) next.add(note.id)
                else next.delete(note.id)
                setChosen(next)
              }}
            />
          )}
          {order.has(note.id) && (
            <span className="nt-rank" aria-label={'第 ' + order.get(note.id) + ' 条'}>
              {order.get(note.id)}
            </span>
          )}
          {renaming === note.id ? (
            <input
              className="field nt-rename"
              aria-label="重命名笔记"
              autoFocus
              maxLength={maxNoteTitle}
              defaultValue={title.slice(0, maxNoteTitle)}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => {
                const field = e.currentTarget
                setRenaming(undefined)
                if (field.value !== field.defaultValue)
                  edit(writeNoteTitle(note.id, field.value.trim(), index))
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !['Enter', 'Escape'].includes(e.key)) return
                e.preventDefault()
                e.stopPropagation()
                const row = e.currentTarget.parentElement
                if (e.key === 'Escape') e.currentTarget.value = e.currentTarget.defaultValue
                e.currentTarget.blur()
                requestAnimationFrame(() =>
                  row?.querySelector<HTMLButtonElement>('.nt-item')?.focus({ preventScroll: true }),
                )
              }}
            />
          ) : (
            <button
              className="nt-item fill"
              aria-current={note.id === active.id ? 'true' : undefined}
              aria-haspopup="menu"
              aria-expanded={menu?.id === note.id}
              {...menuEvents(note.id, setMenu)}
              onClick={() => selector.current(note.id)}
            >
              <span className="cut">
                {note.pinned && <Pin aria-label="已置顶" />}
                {title}
              </span>
              {duplicate && <span className="cut muted">{description(note)}</span>}
              {note.source && (
                <span className="row muted nt-note-origin">
                  <span className="cut">{paperNames.get(note.source.paperId) ?? '缺少文献'}</span>
                  <span>
                    第 {note.source.page} 页
                    {note.premises?.length ? ' · ' + note.premises.length + ' 条前提' : ''}
                  </span>
                </span>
              )}
            </button>
          )}
        </div>
      )
    })
  }, [active.id, chosen, setChosen, index, matches, paperNames, renaming, edit, menu?.id])
  const missing = picked.some((n) => n.source && !paperNames.has(n.source.paperId))
  const ready = picked.length > 0 && picked.every((n) => n.text.trim() || n.source?.quote.trim())
  return (
    <>
      {index.tagCounts.size > 0 && (
        <select
          className="field nt-tag-filter"
          aria-label="筛选标签"
          value={tag}
          onChange={(e) => setFilter(e.target.value ? '#' + e.target.value : '')}
        >
          <option value="">全部标签</option>
          {Array.from(index.tagCounts).map(([name, n]) => (
            <option key={name} value={name}>
              #{name} · {n}
            </option>
          ))}
        </select>
      )}
      {chosen && (
        <div className="nt-batch-actions">
          <button
            type="button"
            className="btn primary nt-batch"
            disabled={!ready || missing}
            title={missing ? '选中笔记的原文缺失' : undefined}
            onClick={() => onInsert(notePayload(picked))}
          >
            用于文稿 · {picked.length}
          </button>
          <button
            type="button"
            className="btn nt-batch"
            disabled={!ready}
            onClick={() => {
              prepare({ ...toAssistant(picked), onAccepted: () => setChosen(undefined) })
            }}
          >
            {picked.length === 1 ? '整理笔记' : '比较笔记'} · {picked.length}
          </button>
        </div>
      )}
      <div ref={list} onScroll={(e) => save(e.currentTarget.scrollTop)} className="nt-list">
        {!matches.length && <div className="muted">未找到笔记</div>}
        {visible}
      </div>
      {menu && target && (
        <NoteMenu
          anchor={menu}
          note={target}
          hasSource={!target.source || paperNames.has(target.source.paperId)}
          close={closeMenu}
          run={(action) => {
            if (action === 'rename') setRenaming(target.id)
            else if (action === 'pin') {
              edit((p) => {
                const note = p.notes.find((n) => n.id === target.id)
                if (!note) return
                if (note.pinned) delete note.pinned
                else note.pinned = true
              })
            } else if (action === 'export') {
              const name = baseName(target.title?.trim() || target.fileName || noteTitle(target))
              download(safeName(name) + '.md', noteMarkdown(target, project.papers), 'text/markdown')
            } else if (action === 'insert') {
              onInsert(notePayload([target]))
            } else onAction(action, target)
          }}
        />
      )}
    </>
  )
}
