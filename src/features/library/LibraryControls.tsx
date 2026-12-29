import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useState } from 'react'
import { Columns2, FolderTree, Search, ChevronDown, ListChecks, Trash2, X, LoaderCircle } from 'lucide-react'
import { TopicTree } from './TopicTree'
import { RemovedPapers } from './RemovedPapers'
import { BatchDialog } from './BatchDialog'
import { unfiled, type TopicIndex } from './topics'
import { filters, type Entry } from './records'
import { clearFilters, orders } from './organization'
import type { LibraryProps } from './shared'
import { firstPage } from './pagination'

type Props = Pick<LibraryProps, 'project' | 'edit' | 'notify'> & {
  reading: boolean
  matches: Entry[]
  index: TopicIndex
  compare: () => void
  clearSelection: () => void
  canCompare: boolean
  selected: Set<string>
}
export function LibraryControls({
  project,
  edit,
  notify,
  reading,
  matches,
  index,
  compare,
  clearSelection,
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
        <span className="muted lib-total">{matches.length} 篇</span>
        {reading && <LoaderCircle className="lib-loading" aria-label="正在本机读取 PDF 首页" role="status" />}
        {!!project.removedPapers?.length && (
          <ToolbarIcon
            label={'已移除 · ' + project.removedPapers.length}
            count={project.removedPapers.length}
            onClick={() => setDialog('removed')}
          >
            <Trash2 />
          </ToolbarIcon>
        )}
        {filtered && (
          <ToolbarIcon label="清除筛选" onClick={() => edit(clearFilters)}>
            <X />
          </ToolbarIcon>
        )}
        <div className="fill" />
        {!!selected.size && (
          <button className="ghost" onClick={clearSelection}>
            清除选择
          </button>
        )}
        <div className="page-actions row">
          <ToolbarIcon label="批量整理" disabled={!matches.length} onClick={() => setDialog('batch')}>
            <ListChecks />
          </ToolbarIcon>
          <ToolbarIcon
            label={selected.size ? '对比文献 · ' + selected.size : '对比文献'}
            count={selected.size}
            disabled={!canCompare}
            onClick={compare}
          >
            <Columns2 />
          </ToolbarIcon>
        </div>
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
