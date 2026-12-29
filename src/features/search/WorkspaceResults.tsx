import { useLayoutEffect } from 'react'
import { RotateCcw } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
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
  const { query, current, update, move, list, page } = useWorkspaceQuery(projects, initial)
  useLayoutEffect(() => consumed(), [consumed])
  function choose(row: WorkspaceResult) {
    if (blocked && row.projectId !== projectId) return
    visit(row, { query, current: row.key, top: list.current?.scrollTop ?? 0 })
  }
  return (
    <Dialog title="搜索全部项目" onClose={onClose}>
      <div className="row search-controls">
        <input
          className="field fill"
          type="search"
          data-focus
          aria-label="搜索全部项目内容"
          maxLength={500}
          placeholder="搜索本机项目和资料"
          value={query}
          onChange={(e) => update(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !page?.items.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              choose(page.items.find((row) => row.key === current) ?? page.items[0])
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              move(e.key === 'ArrowDown' ? 1 : -1)
            }
          }}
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
      {blocked && (
        <p role="status" className="muted">
          请先停止当前任务或等待导入完成，再切换项目。
        </p>
      )}
      <div className="scroller results search-results" ref={list} aria-busy={!page}>
        {page?.items.map((row) => {
          const { hit, projectId: id, projectName, key } = row
          return (
            <div className="search-entry" key={key} aria-current={key === current ? 'location' : undefined}>
              <div className="row">
                <button
                  className="list-row fill"
                  onClick={() => choose(row)}
                  disabled={blocked && id !== projectId}
                >
                  <TabIcon id={hit.tab} />
                  <span className="cut fill">{hit.title}</span>
                  <span className="cut muted" title={projectName + ' · ' + hit.category}>
                    {hit.tab === 'home'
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
        <p className="muted" role="status">
          {page.items.length === resultLimit
            ? '已显示前 ' + resultLimit + ' 项，请细化关键词。'
            : '资料较多，仅检索了部分内容。'}
        </p>
      )}
    </Dialog>
  )
}
