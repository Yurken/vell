import { useListPosition } from './useNotePosition'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ListChecks, Search, X } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { Note, Prepare, Project } from '../../shared/model'
import { description, keyOf, type NoteIndex } from './links'
import { noteTitle, toAssistant, type NotesProps } from './shared'
import { pickedNotes, notePayload } from './recovery'

type Props = {
  project: Project
  edit: NotesProps['edit']
  active: Note
  matches: Note[]
  index: NoteIndex
  filter: string
  setFilter: (value: string) => void
  select: (id: string) => void
  prepare: Prepare
  onInsert: NotesProps['onInsert']
}
export function NotesSidebar({
  project,
  edit,
  active,
  matches,
  index,
  filter,
  setFilter,
  select,
  prepare,
  onInsert,
}: Props) {
  const [chosen, setChosen] = useState<Set<string>>()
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
          <button
            className="nt-item fill"
            aria-current={note.id === active.id ? 'true' : undefined}
            onClick={() => selector.current(note.id)}
          >
            <span className="cut">{title}</span>
            {duplicate && <span className="cut muted">{description(note)}</span>}
            {note.source && (
              <span className="cut muted">
                {paperNames.get(note.source.paperId) ?? '缺少文献'} · 第 {note.source.page} 页
              </span>
            )}
          </button>
        </div>
      )
    })
  }, [active.id, chosen, index, matches, paperNames])
  const missing = picked.some((n) => n.source && !paperNames.has(n.source.paperId))
  const ready = picked.length > 0 && picked.every((n) => n.text.trim() || n.source?.quote.trim())
  const tag = filter.startsWith('#') && index.tagCounts.has(filter.slice(1)) ? filter.slice(1) : ''
  return (
    <div className="nt-sidebar">
      <div className="row nt-filter">
        <label className="row nt-search fill">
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
        {(project.notes.length > 1 || chosen) && (
          <IconButton
            label={chosen ? '退出多选' : '多选笔记'}
            onClick={() => setChosen(chosen ? undefined : new Set())}
          >
            {chosen ? <X /> : <ListChecks />}
          </IconButton>
        )}
      </div>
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
              prepare(toAssistant(picked))
              setChosen(undefined)
            }}
          >
            交给 Vell · {picked.length}
          </button>
        </div>
      )}
      <div ref={list} onScroll={(e) => save(e.currentTarget.scrollTop)} className="nt-list">
        {!matches.length && <div className="muted">未找到笔记</div>}
        {visible}
      </div>
    </div>
  )
}
