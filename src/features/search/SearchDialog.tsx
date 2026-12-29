import { useState } from 'react'
import type { Prepare, Project, Source, WebExcerpt } from '../../shared/model'
import type { useWorkspaceSearch } from '../workspace/useWorkspaceSearch'
import type { WorkspaceQuery } from './workspaceSearch'
import { WorkspaceResults } from './WorkspaceResults'
import { unavailable, type ToolId } from '../tools/catalog'
import { Dialog } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import type { Insert } from '../writing/shared'
import { insertItem } from './transfer'
import { resultKey, type Result } from './continuation'
import { useSearchDismiss } from './useSearchDismiss'
import { useProjectSearch } from './useProjectSearch'
import { SearchControls } from './SearchControls'
import { SearchResult } from './SearchResult'
import './search.css'

type Props = {
  launch: (id: ToolId) => void
  workspaceSearch: ReturnType<typeof useWorkspaceSearch>
  project: Project
  onSplit?: (s: Source) => void
  onPick: (hit: Hit) => void
  onClose: () => void
  prepare: Prepare
  onInsert: (item: Insert) => void
  onNote: (text: string, s?: Source, stay?: boolean, web?: WebExcerpt) => void
}

export function SearchDialog(props: Props) {
  const { workspaceSearch, project, onClose } = props
  const [all, showAll] = useState<WorkspaceQuery | undefined>(workspaceSearch.resume)
  const [localQuery, setLocalQuery] = useState<string>()
  const multiple = workspaceSearch.projects.length > 1
  const cancel = useSearchDismiss(project, !!workspaceSearch.resume, onClose)
  if (multiple && all)
    return (
      <WorkspaceResults
        search={workspaceSearch}
        projectId={project.id}
        initial={all}
        local={(query) => {
          setLocalQuery(query)
          showAll(undefined)
        }}
        onClose={cancel}
      />
    )
  return (
    <ProjectSearch
      key={project.id}
      {...props}
      cancel={cancel}
      localQuery={localQuery}
      searchAll={multiple ? (query) => showAll({ query, top: 0 }) : undefined}
    />
  )
}

type LocalProps = Props & { localQuery?: string; cancel: () => void; searchAll?: (q: string) => void }
function ProjectSearch({
  project: p,
  launch,
  workspaceSearch,
  onPick,
  onSplit,
  onClose,
  prepare,
  onInsert,
  onNote,
  localQuery,
  cancel,
  searchAll,
}: LocalProps) {
  const state = useProjectSearch(p, localQuery)
  const { q, picked, select, expanded, expand, list, pending, current, result, choices, lost, toggle, save } =
    state
  function leave(row?: Result) {
    save(row)
    onClose()
  }
  function visit(row: Result) {
    if (row.hit.tool) {
      if (unavailable(row.hit.tool, workspaceSearch.blocked)) return
      save(row)
      launch(row.hit.tool)
    } else {
      save(row)
      onPick(row.hit)
    }
  }
  return (
    <Dialog title="搜索项目" onClose={cancel}>
      <SearchControls state={state} project={p} visit={visit} searchAll={searchAll} />
      {!!lost && (
        <span className="muted" role="status">
          {lost} 段资料已变更或移除，请重新选择
        </span>
      )}
      <div className="scroller results search-results" ref={list}>
        {result.map((row, i) => {
          const { item } = row
          const isOpen = !!item && expanded === item.id
          return (
            <SearchResult
              disabled={!!row.hit.tool && unavailable(row.hit.tool, workspaceSearch.blocked)}
              key={item?.id ?? i}
              project={p}
              row={row}
              isOpen={isOpen}
              checked={!!item && picked.some((x) => x.id === item.id)}
              full={picked.length >= 12}
              current={!!current && resultKey(row) === current}
              pick={() => visit(row)}
              expand={() => expand(isOpen ? undefined : item?.id)}
              toggle={toggle}
              targets={choices(row)}
              target={isOpen ? state.splitIndex : 0}
              choose={state.choose}
              split={
                onSplit
                  ? (s) => {
                      leave(row)
                      onSplit(s)
                    }
                  : undefined
              }
              onNote={(...args) => {
                leave(row)
                onNote(...args)
              }}
              onInsert={(insertion) => {
                leave(row)
                onInsert(insertion)
              }}
            />
          )
        })}
        {!result.length && <p className="muted">{pending ? '正在检索…' : '未找到匹配的资料'}</p>}
      </div>
      {!!picked.length && (
        <div className="row wrap">
          <div className="fill cut" title={picked.map((x) => x.material.label).join('\n')}>
            已选 {picked.length} 段资料
          </div>
          <button className="ghost" onClick={() => select([])}>
            清空选择
          </button>
          <button
            className="btn"
            onClick={() => {
              leave()
              onInsert({ text: '', items: picked.map(insertItem) })
            }}
          >
            批量入稿
          </button>
          <button
            className="btn primary"
            onClick={() => {
              leave()
              prepare({
                prompt: q.trim() || '核对所选资料及其依据。',
                materials: picked.map((x) => ({ ...x.material, web: x.web })),
              })
            }}
          >
            交给 Vell
          </button>
        </div>
      )}
    </Dialog>
  )
}
