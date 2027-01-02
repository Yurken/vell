import { useLayoutEffect } from 'react'
import { RotateCcw } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import { TabIcon } from '../workspace/Navigation'
import type { useWorkspaceSearch } from '../workspace/useWorkspaceSearch'
import type { WorkspaceQuery, WorkspaceResult } from './workspaceSearch'
import { useWorkspaceQuery } from './useWorkspaceQuery'
import { resultLimit } from './workspaceSearch'

export function WorkspaceResults({
  initial,
  search,
  projectId,
  local,
  onClose,
}: {
  initial: WorkspaceQuery
  search: ReturnType<typeof useWorkspaceSearch>
  projectId: string
  local: (query: string) => void
  onClose: () => void
}) {
  const { projects, blocked, visit, consumed } = search
  const disabled = (row: WorkspaceResult) => blocked && row.projectId !== projectId
  const { query, update, list, page, listId, rowId, activeIndex, inputProps, navigate, invalid } =
    useWorkspaceQuery(projects, initial, disabled)
  useLayoutEffect(() => consumed(), [consumed])
  function choose(row: WorkspaceResult) {
    if (disabled(row)) return
    visit(row, { query, current: row.key, top: list.current?.scrollTop ?? 0 })
  }
  return (
    <TaskPanel placement="wide"
      title="搜索全部项目"
      onClose={onClose}
      header={
        <div className="row search-controls fill">
          <input
            className="fill"
            type="search"
            data-focus
            aria-label="搜索全部项目内容"
            {...inputProps}
            maxLength={500}
            placeholder="搜索本机项目和资料"
            value={query}
            onChange={(e) => update(e.target.value)}
            onKeyDown={(e) => navigate(e, choose)}
          />
          <button className="ghost" onClick={() => local(query)}>
            当前项目
          </button>
          {!!query && (
            <IconButton label="清空搜索" onClick={() => update('')}>
              <RotateCcw />
            </IconButton>
          )}
        </div>
      }
    >
      {blocked && (
        <p role="status" className="hint">
          <strong>请先停止当前任务或等待导入完成，</strong>再切换项目。
        </p>
      )}
      {invalid && !blocked && (
        <span className="hint" role="status">
          原结果已失效，<strong>请重新选择。</strong>
        </span>
      )}
      <div className="scroller results search-results" id={listId} ref={list} aria-busy={!page}>
        {page?.items.map((row, index) => {
          const { hit, projectId: id, projectName, key } = row
          return (
            <div
              className="search-entry"
              key={key}
              id={rowId(index)}
              data-search-row=""
              aria-current={index === activeIndex ? 'location' : undefined}
            >
              <div className="row">
                <button className="list-row fill" onClick={() => choose(row)} disabled={disabled(row)}>
                  <TabIcon id={hit.tab} />
                  <span className="cut fill">{hit.title}</span>
                  <span className="cut muted" title={projectName + ' · ' + hit.category}>
                    {hit.category === '项目'
                      ? id === projectId
                        ? '当前项目'
                        : '项目'
                      : projectName + ' · ' + hit.category}
                  </span>
                </button>
              </div>
            </div>
          )
        })}
        {!page?.items.length && <p className="muted">{page ? '未找到匹配的资料' : '正在检索…'}</p>}
      </div>
      {page?.limited && (
        <p className="hint" role="status">
          {page.items.length === resultLimit
            ? '已显示前 ' + resultLimit + ' 项，请细化关键词。'
            : '资料较多，仅检索了部分内容。'}
        </p>
      )}
    </TaskPanel>
  )
}
