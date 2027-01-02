import { useState } from 'react'
import type { AnnotationLink, Prepare, Project, Source, WebExcerpt } from '../../shared/model'
import type { useWorkspaceSearch } from '../workspace/useWorkspaceSearch'
import type { WorkspaceQuery } from './workspaceSearch'
import { WorkspaceResults } from './WorkspaceResults'
import { unavailable, type ToolId } from '../tools/catalog'
import { TaskPanel } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import type { Insert } from '../writing/shared'
import { insertItem, materialForQuestion } from './transfer'
import type { Result } from './continuation'
import { useSearchDismiss } from './useSearchDismiss'
import { quickDestination, useProjectSearch } from './useProjectSearch'
import { SearchControls, SearchOptions, SearchScopes } from './SearchControls'
import { SearchSelection } from './SearchSelection'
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
  onInsert: (item: Insert, onAccepted: () => void) => void
  onNote: (text: string, s?: Source, stay?: boolean, web?: WebExcerpt, annotation?: AnnotationLink) => void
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
  const state = useProjectSearch(p, localQuery, workspaceSearch.blocked)
  const { q, picked, select, expanded, expand, list, pending, result, choices, lost, toggle, save } = state
  function handleReferences(attachReferences = false) {
    prepare({
      attachReferences,
      onAccepted: () => leave(),
      prompt: '核对所选资料及其依据，区分已有结论、证据和待验证的问题。',
      materials: picked.map((item) => materialForQuestion(p, item)),
    })
  }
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
    <TaskPanel
      placement="top"
      title="搜索项目"
      header={<SearchControls state={state} visit={visit} searchAll={searchAll} />}
      onClose={cancel}
    >
      <SearchOptions state={state} project={p} />
      {!!lost && (
        <span className="hint" role="status">
          {lost} 段资料已变更或移除，<strong>请重新选择。</strong>
        </span>
      )}
      <div className="scroller results search-results" ref={list} id={state.listId}>
        {result.map((row, i) => {
          const { item } = row
          const isOpen = !!item && expanded === item.id
          return (
            <SearchResult
              group={groupTitle(result, i, q)}
              disabled={!!row.hit.tool && unavailable(row.hit.tool, workspaceSearch.blocked)}
              key={item?.id ?? i}
              project={p}
              row={row}
              isOpen={isOpen}
              checked={!!item && picked.some((x) => x.id === item.id)}
              full={picked.length >= 12}
              current={state.activeIndex === i}
              rowId={state.rowId(i)}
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
              onInsert={(insertion) => onInsert(insertion, () => leave(row))}
            />
          )
        })}
        {!result.length && <p className="muted">{pending ? '正在检索…' : '未找到匹配的资料'}</p>}
      </div>
      {!!picked.length && (
        <div className="row wrap search-actions">
          <SearchSelection project={p} picked={picked} select={select} />
          <button className="ghost" onClick={() => select([])}>
            清空选择
          </button>
          <button
            className="btn"
            onClick={() => onInsert({ text: '', items: picked.map(insertItem) }, () => leave())}
          >
            批量入稿
          </button>
          <button className="btn" onClick={() => handleReferences(true)}>
            添加到任务
          </button>
          <button className="btn primary" onClick={() => handleReferences()}>
            核对所选资料
          </button>
        </div>
      )}
      <SearchScopes state={state} />
    </TaskPanel>
  )
}

function searchGroup({ hit }: Result) {
  if (hit.tool) return '内置技能'
  if (quickDestination(hit)) return '快捷访问'
  return hit.category === '前往' ? '项目页面' : '项目资料'
}

function groupTitle(rows: Result[], index: number, query: string) {
  if (query.trim()) return
  const title = searchGroup(rows[index])
  if (!index || searchGroup(rows[index - 1]) !== title) return title
}
