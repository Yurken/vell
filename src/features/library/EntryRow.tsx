import { ToolbarIcon } from '../../shared/ToolbarButton'
import { BookOpen, ChevronDown, FileText, Folder, Pencil, FilePenLine } from 'lucide-react'
import { paperTab, type Paper } from '../../shared/model'
import { Cite } from '../../shared/ui'
import { accessLabel, hasPdf, statusLabels, statusOf, type Entry } from './records'
import { tagsOf, type LibraryProps, type Extract } from './shared'
import type { Candidate } from './types'
import type { TopicRow } from './topics'
import { firstPage } from './pagination'

export function EntryRow({
  entry,
  notes,
  topics,
  versions,
  review,
  selected,
  controls,
  toggle,
  screen,
  edit,
  pair,
}: {
  entry: Entry
  notes?: Extract[]
  topics?: TopicRow[]
  versions?: Paper[]
  review: (to: string) => void
  selected: boolean
  controls: LibraryProps
  toggle: () => void
  edit: () => void
  screen: () => void
  pair: (item: Candidate) => void
}) {
  const { project, openSource, onInsert, go } = controls
  const status = statusOf(entry)
  const meta = [entry.authors, entry.venue, entry.year, entry.doi].filter(Boolean).join(' · ')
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
        {!!versions?.length && hasPdf(entry) && (
          <details className="lib-excerpts">
            <summary>相关版本 · {versions.length}</summary>
            <div className="lib-meta">
              当前 · {entry.fileName} · {entry.id.slice(0, 8)}
            </div>
            {versions.map((item) => (
              <div className="row" key={item.id}>
                <button className="link lib-peer fill" onClick={() => go(paperTab(item.id))}>
                  {[item.title, item.year, item.fileName, item.id.slice(0, 8)].filter(Boolean).join(' · ')}
                </button>
                <button className="ghost" onClick={() => review(item.id)}>
                  核对版本
                </button>
              </div>
            ))}
          </details>
        )}
        {(!!entry.tags || !!topics?.length) && (
          <div className="lib-tags">
            {topics?.map(({ topic, path }) => (
              <button
                key={'folder-' + topic.id}
                className="lib-entry-topic"
                title={path}
                aria-label={'查看主题 · ' + path}
                onClick={(e) => {
                  e.currentTarget.closest('#middle > .scroller')?.scrollTo(0, 0)
                  controls.edit((p) => {
                    p.libraryTopic = topic.id
                    firstPage(p)
                  })
                }}
              >
                <Folder />
                {topic.name}
              </button>
            ))}
            {tagsOf(entry.tags).map((tag) => (
              <button
                key={tag}
                onClick={(e) => {
                  e.currentTarget.closest('#middle > .scroller')?.scrollTo(0, 0)
                  controls.edit((p) => {
                    p.filter = tag
                    firstPage(p)
                  })
                }}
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
                  <ToolbarIcon label="用于文稿" onClick={() => onInsert(note.source)}>
                    <FilePenLine />
                  </ToolbarIcon>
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
      <ToolbarIcon label="编辑文献信息" onClick={edit}>
        <Pencil />
      </ToolbarIcon>
    </div>
  )
}
