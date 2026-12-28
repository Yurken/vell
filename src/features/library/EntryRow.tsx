import { BookOpen, ChevronDown, FileText, Pencil, Quote } from 'lucide-react'
import { paperTab } from '../../shared/model'
import { Cite, IconButton } from '../../shared/ui'
import { accessLabel, hasPdf, statusLabels, statusOf, type Entry } from './records'
import { tagsOf, type LibraryProps, type Extract } from './shared'
import type { Candidate } from './types'

export function EntryRow({
  entry,
  notes,
  selected,
  controls,
  toggle,
  screen,
  edit,
  pair,
}: {
  entry: Entry
  notes?: Extract[]
  selected: boolean
  controls: LibraryProps
  toggle: () => void
  edit: () => void
  screen: () => void
  pair: (item: Candidate) => void
}) {
  const { project, openSource, onInsert, go } = controls
  const status = statusOf(entry)
  const meta = [entry.authors, entry.year, entry.doi].filter(Boolean).join(' · ')
  return (
    <div className="list-row lib-entry">
      <input
        className="lib-select"
        type="checkbox"
        aria-label={'选择 ' + entry.title}
        checked={selected}
        disabled={status === 'excluded'}
        onChange={toggle}
      />
      {hasPdf(entry) ? (
        <FileText className="lib-file" aria-hidden />
      ) : (
        <BookOpen className="lib-book" aria-hidden />
      )}
      <div className="fill">
        <button className="lib-open" onClick={() => (hasPdf(entry) ? go(paperTab(entry.id)) : screen())}>
          {entry.title}
        </button>
        {meta && <div className="lib-meta">{meta}</div>}
        {!!entry.tags && (
          <div className="lib-tags">
            {tagsOf(entry.tags).map((tag) => (
              <button
                key={tag}
                onClick={() =>
                  controls.edit((p) => {
                    p.filter = tag
                  })
                }
              >
                {tag}
              </button>
            ))}
          </div>
        )}
        {entry.screening?.reason && (
          <div className="lib-meta">
            {status === 'excluded' ? '排除' : '纳入'}理由 · {entry.screening.reason}
          </div>
        )}
        {entry.abstract && (
          <details className="lib-excerpts">
            <summary>摘要</summary>
            <p className="lib-abstract">{entry.abstract}</p>
          </details>
        )}
        {notes && (
          <details className="lib-excerpts">
            <summary>{notes.length} 条摘录</summary>
            {notes.map((note) => (
              <div className="lib-excerpt" key={note.id}>
                <p>{note.text}</p>
                <div className="row">
                  <Cite project={project} source={note.source} onOpen={openSource} />
                  <button className="btn" onClick={() => onInsert(note.source)}>
                    <Quote />
                    用于文稿
                  </button>
                </div>
              </div>
            ))}
          </details>
        )}
      </div>
      <div className="lib-state">
        <span className="lib-meta">
          {accessLabel(entry)}
          {hasPdf(entry) ? ' · 第 ' + entry.page + ' 页' : ''}
        </span>
        {!hasPdf(entry) && (
          <button className="link" onClick={() => pair(entry)}>
            补充全文
          </button>
        )}
      </div>
      <button className="ghost lib-screen" onClick={screen}>
        {statusLabels[status]}
        <ChevronDown />
      </button>
      <IconButton label="编辑文献信息" onClick={edit}>
        <Pencil />
      </IconButton>
    </div>
  )
}
