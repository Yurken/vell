import { useEffect, useMemo, useState } from 'react'
import { Columns2, LibraryBig, Plus, Search, SearchCheck } from 'lucide-react'
import { IconButton, Title } from '../../shared/ui'
import { MetadataDialog } from './LibraryDialogs'
import { Discovery } from './Discovery'
import { PairDialog, ScreeningDialog } from './RecordDialogs'
import { EntryRow } from './EntryRow'
import { Matrix } from './Matrix'
import { effectiveSelection, groupExcerpts, filterPapers, type LibraryProps } from './shared'
import { entries, filters, inFilter, statusOf, type Entry } from './records'
import type { Candidate } from './types'
import './library.css'

type DialogState =
  | { type: 'pair'; item: Candidate }
  | { type: 'screen' | 'metadata'; item: Entry }
  | { type: 'discover'; query?: string; key?: string }

export function Library(props: LibraryProps) {
  const { project, go, edit, onImport, notify, onGlobal, discover, onDiscoverClosed } = props
  const { papers, filter, candidates, libraryFilter = 'all' } = project
  const [dialog, setDialog] = useState<DialogState>()
  const close = () => setDialog(undefined)
  useEffect(() => {
    if (!discover) return
    setDialog({ type: 'discover', query: discover.query, key: discover.id })
    onDiscoverClosed?.()
  }, [discover, onDiscoverClosed])
  const pair = (item: Candidate) => setDialog({ type: 'pair', item })
  const excerpts = useMemo(() => groupExcerpts(project.notes), [project.notes])
  const selected = effectiveSelection(project)
  const items = useMemo(() => [...(candidates ?? []), ...papers], [candidates, papers])
  const matches = useMemo(() => {
    const words = filter.normalize('NFKC').toLowerCase().split(/\s+/u).filter(Boolean)
    const books = (candidates ?? []).filter((item) => {
      const text = [
        item.title,
        item.doi,
        item.authors,
        item.year,
        item.tags,
        item.abstract,
        item.screening?.reason,
      ]
        .join('\n')
        .normalize('NFKC')
        .toLowerCase()
      return words.every((w) => text.includes(w))
    })
    return [...books, ...filterPapers(papers, excerpts, filter)].filter((item) =>
      inFilter(item, libraryFilter),
    )
  }, [papers, candidates, filter, excerpts, libraryFilter])
  const available = matches.filter((item) => statusOf(item) !== 'excluded')
  function toggle(id: string) {
    edit((p) => {
      const ids = effectiveSelection(p)
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      p.comparisonIds = [...ids]
    })
  }
  function compare() {
    if (!selected.size)
      edit((p) => {
        p.comparisonIds = available.map((item) => item.id)
      })
    go('matrix')
  }
  const rows = items.filter((item) => (selected.size ? selected.has(item.id) : statusOf(item) !== 'excluded'))
  return (
    <div className="page lib-root">
      {project.view === 'matrix' ? (
        <Matrix items={rows} excerpts={excerpts} controls={props} onPair={pair} />
      ) : (
        <>
          <Title
            actions={
              <>
                {onGlobal && (
                  <IconButton label="全库文献" onClick={onGlobal}>
                    <LibraryBig />
                  </IconButton>
                )}
                <button className="btn" onClick={() => setDialog({ type: 'discover' })}>
                  <SearchCheck />
                  发现文献
                </button>
                <button className="btn primary" onClick={onImport}>
                  <Plus />
                  导入 PDF
                </button>
              </>
            }
          >
            文献库
          </Title>
          {!items.length ? (
            <div className="empty">将 PDF 拖入此处</div>
          ) : (
            <>
              <div className="row lib-controls">
                <label className="row lib-search fill">
                  <Search aria-hidden />
                  <input
                    type="search"
                    className="field"
                    aria-label="筛选文献"
                    placeholder="搜索标题、作者、摘要或摘录"
                    value={filter}
                    onChange={(e) =>
                      edit((p) => {
                        p.filter = e.target.value
                      })
                    }
                  />
                </label>
                <select
                  className="field lib-filter"
                  aria-label="文献范围"
                  value={libraryFilter}
                  onChange={(e) =>
                    edit((p) => {
                      p.libraryFilter = e.target.value as typeof libraryFilter
                    })
                  }
                >
                  {Object.entries(filters).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <span className="muted">{matches.length} 篇</span>
                {selected.size > 0 && (
                  <button
                    className="ghost"
                    onClick={() =>
                      edit((p) => {
                        p.comparisonIds = []
                      })
                    }
                  >
                    清除选择
                  </button>
                )}
                <button className="btn" disabled={!available.length && !selected.size} onClick={compare}>
                  <Columns2 />
                  对比文献{selected.size ? ' · ' + selected.size : ''}
                </button>
              </div>
              {!matches.length && (
                <div className="empty">
                  未找到文献
                  <button
                    className="btn"
                    onClick={() =>
                      edit((p) => {
                        p.filter = ''
                        p.libraryFilter = 'all'
                      })
                    }
                  >
                    清除筛选
                  </button>
                </div>
              )}
              {matches.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  notes={excerpts.get(entry.id)}
                  selected={selected.has(entry.id)}
                  controls={props}
                  toggle={() => toggle(entry.id)}
                  edit={() => setDialog({ type: 'metadata', item: entry })}
                  screen={() => setDialog({ type: 'screen', item: entry })}
                  pair={pair}
                />
              ))}
            </>
          )}
        </>
      )}
      {dialog?.type === 'discover' && (
        <Discovery {...props} key={dialog.key} initial={dialog.query} onClose={close} />
      )}
      {dialog?.type === 'pair' && <PairDialog {...props} entry={dialog.item} onClose={close} />}
      {dialog?.type === 'screen' && <ScreeningDialog {...props} entry={dialog.item} onClose={close} />}
      {dialog?.type === 'metadata' && (
        <MetadataDialog
          paper={dialog.item}
          onClose={close}
          save={(metadata) => {
            edit((p) => {
              const record = entries(p).find((f) => f.id === dialog.item.id)
              if (record) Object.assign(record, metadata)
            })
            close()
            notify('已更新文献信息')
          }}
        />
      )}
    </div>
  )
}
