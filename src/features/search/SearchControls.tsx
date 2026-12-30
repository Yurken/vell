import { SlidersHorizontal, RotateCcw } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { Project } from '../../shared/model'
import { HybridControls } from './HybridControls'
import { cap } from './usePageMatches'
import { scopes, type Scope } from './corpus'
import { forgetSearch, type Result } from './continuation'
import type { useProjectSearch } from './useProjectSearch'

export function SearchControls({
  state,
  visit,
  searchAll,
}: {
  state: ReturnType<typeof useProjectSearch>
  visit: (row: Result) => void
  searchAll?: (q: string) => void
}) {
  const { q, setQ, advanced, configure, hybrid, reset, startOver, dirty, input } = state
  return (
    <div className="row search-controls fill">
      <input
        className="fill"
        type="search"
        aria-label="搜索项目内容"
        {...state.inputProps}
        data-focus
        ref={input}
        maxLength={500}
        value={q}
        placeholder="搜索项目内容或前往页面"
        onChange={(e) => {
          setQ(e.target.value)
          reset()
        }}
        onKeyDown={(e) => {
          if (!hybrid.pending) state.navigate(e, visit)
        }}
      />
      {searchAll && (
        <button
          className="ghost"
          disabled={hybrid.pending}
          onClick={() => {
            state.save()
            searchAll(q)
          }}
        >
          全部项目
        </button>
      )}
      <IconButton
        label="混合检索"
        aria-pressed={advanced}
        onClick={() => {
          configure(!advanced)
          reset()
        }}
      >
        <SlidersHorizontal />
      </IconButton>
      {dirty && (
        <IconButton label="清空搜索" onClick={startOver}>
          <RotateCcw />
        </IconButton>
      )}
    </div>
  )
}

type State = ReturnType<typeof useProjectSearch>

export function SearchScopes({ state }: { state: State }) {
  return (
    <div className="search-scopes" role="group" aria-label="检索范围">
      {(Object.keys(scopes) as Scope[]).map((id) => (
        <button
          key={id}
          aria-pressed={state.scope === id}
          onClick={() => {
            if (id !== state.scope) {
              state.setScope(id)
              state.reset()
              state.scan.resume()
            }
            state.input.current?.focus()
          }}
        >
          {scopes[id]}
        </button>
      ))}
    </div>
  )
}

export function SearchOptions({ state, project: p }: { state: State; project: Project }) {
  const {
    q,
    include,
    setInclude,
    selected,
    setSelected,
    advanced,
    clear,
    confirmClear,
    hybrid,
    allowPdf,
    active,
    scan,
    pages,
    corpus,
    ready,
    reset,
    select,
  } = state
  return (
    <>
      {state.invalid && (
        <span className="hint" role="status">
          原结果已失效，<strong>请重新选择。</strong>
        </span>
      )}
      {allowPdf && (
        <div className="row wrap search-fulltext">
          <label className="row">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => {
                setInclude(e.target.checked)
                reset()
                scan.resume()
              }}
            />
            检索 PDF 全文
          </label>
          {active && (
            <>
              <select
                className="field fill"
                value={selected}
                aria-label="全文范围"
                onChange={(e) => {
                  setSelected(e.target.value)
                  scan.resume()
                  reset()
                }}
              >
                <option value="">全部原件</option>
                {p.papers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>
              <span className="muted">
                {pages.items.length >= cap
                  ? '已显示前 ' + cap + ' 页'
                  : '已读取 ' + scan.done + '/' + (selected ? 1 : p.papers.length) + ' 篇'}
                {scan.reused ? ' · 复用 ' + scan.reused + ' 篇索引' : ''}
                {scan.blank ? ' · ' + scan.blank + ' 篇无文字层' : ''}
                {scan.failed ? ' · 无法读取 ' + scan.failed + ' 篇' : ''}
                {scan.limited && <strong> · 范围过大，请指定原件</strong>}
              </span>
              {(scan.running || scan.stopped) && (
                <button className="ghost" onClick={scan.stopped ? scan.resume : scan.stop}>
                  {scan.stopped ? '继续' : '停止'}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {advanced && (
        <HybridControls
          hybrid={hybrid}
          q={q}
          corpus={corpus}
          ready={!!ready}
          clear={clear}
          confirmClear={confirmClear}
          setInclude={(value) => {
            setInclude(value)
            forgetSearch()
            select([])
            reset()
          }}
        />
      )}
    </>
  )
}
