import { useState } from 'react'
import { Columns2, FolderTree, Search, ChevronDown, ListChecks } from 'lucide-react'
import { TopicTree } from './TopicTree'
import { RemovedPapers } from './RemovedPapers'
import { BatchDialog } from './BatchDialog'
import { unfiled, type TopicIndex } from './topics'
import { filters, type Entry } from './records'
import { clearFilters, orders } from './organization'
import type { LibraryProps } from './shared'
import { firstPage } from './pagination'

type Props = Pick<LibraryProps, 'project' | 'edit' | 'notify'> & {
  matches: Entry[]
  index: TopicIndex
  compare: () => void
  canCompare: boolean
  selected: Set<string>
}
export function LibraryControls({
  project,
  edit,
  notify,
  matches,
  index,
  compare,
  canCompare,
  selected,
}: Props) {
  const [dialog, setDialog] = useState<'tree' | 'batch' | 'removed'>()
  const close = () => setDialog(undefined)
  const { filter, libraryFilter = 'all', libraryTopic, librarySort = 'default' } = project
  const active = libraryTopic === unfiled ? '未归类' : index.byTopic.get(libraryTopic ?? '')?.path
  const filtered = !!libraryTopic || !!filter || libraryFilter !== 'all'
  return (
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
                firstPage(p)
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
              firstPage(p)
            })
          }
        >
          {Object.entries(filters).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="field lib-filter"
          aria-label="文献排序"
          value={librarySort}
          onChange={(e) =>
            edit((p) => {
              p.librarySort = e.target.value as typeof librarySort
              firstPage(p)
            })
          }
        >
          {Object.entries(orders).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="lib-scope row wrap">
        <button
          className={'ghost lib-topic-picker' + (active ? ' on' : '')}
          title={active ?? '文献主题'}
          aria-label="文献主题"
          onClick={() => setDialog('tree')}
        >
          <FolderTree />
          <span className="cut">{active ?? '全部主题'}</span>
          <ChevronDown />
        </button>
        <span className="muted">{matches.length} 篇</span>
        {!!project.removedPapers?.length && (
          <button className="ghost" onClick={() => setDialog('removed')}>
            已移除 · {project.removedPapers.length}
          </button>
        )}
        {filtered && (
          <button className="link" onClick={() => edit(clearFilters)}>
            清除筛选
          </button>
        )}
        <div className="fill" />
        {!!selected.size && (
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
        <button className="ghost" disabled={!matches.length} onClick={() => setDialog('batch')}>
          <ListChecks />
          批量整理
        </button>
        <button className="btn" disabled={!canCompare} onClick={compare}>
          <Columns2 />
          对比文献{selected.size ? ' · ' + selected.size : ''}
        </button>
      </div>
      {dialog === 'tree' && <TopicTree index={index} edit={edit} project={project} close={close} />}
      {dialog === 'removed' && <RemovedPapers project={project} notify={notify} edit={edit} close={close} />}
      {dialog === 'batch' && (
        <BatchDialog
          index={index}
          items={matches}
          selected={selected}
          edit={edit}
          notify={notify}
          close={close}
          topic={libraryTopic}
        />
      )}
    </>
  )
}
