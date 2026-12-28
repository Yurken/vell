import { useState } from 'react'
import { ListChecks, Search, X } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { Note, Prepare, Project } from '../../shared/model'
import { description, keyOf, type NoteIndex } from './links'
import { noteTitle, toAssistant } from './shared'

type Props = {
  project: Project
  active: Note
  matches: Note[]
  index: NoteIndex
  filter: string
  setFilter: (value: string) => void
  select: (id: string) => void
  prepare: Prepare
}
export function NotesSidebar({ project, active, matches, index, filter, setFilter, select, prepare }: Props) {
  const [chosen, setChosen] = useState<Set<string>>()
  const paperNames = new Map(project.papers.map((p) => [p.id, p.title]))
  const picked = chosen ? project.notes.filter((n) => chosen.has(n.id)) : []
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
        {project.notes.length > 1 && (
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
        <button
          type="button"
          className="btn primary nt-batch"
          disabled={!picked.length}
          onClick={() => {
            prepare(toAssistant(picked))
            setChosen(undefined)
          }}
        >
          交给 Vell · {picked.length}
        </button>
      )}
      <div className="nt-list">
        {!matches.length && <div className="muted">未找到笔记</div>}
        {matches.map((note) => {
          const title = noteTitle(note)
          const duplicate = (index.byTitle.get(keyOf(title))?.length ?? 0) > 1
          return (
            <div className="row nt-record" key={note.id}>
              {chosen && (
                <input
                  type="checkbox"
                  checked={chosen.has(note.id)}
                  disabled={!note.text.trim() && !note.source?.quote.trim()}
                  aria-label={'选择笔记 · ' + title}
                  onChange={(e) => {
                    const next = new Set(chosen)
                    if (e.target.checked) next.add(note.id)
                    else next.delete(note.id)
                    setChosen(next)
                  }}
                />
              )}
              <button
                className="nt-item fill"
                aria-current={note.id === active.id ? 'true' : undefined}
                onClick={() => select(note.id)}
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
        })}
      </div>
    </div>
  )
}
