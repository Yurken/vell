import { SlidersHorizontal, RotateCcw } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { Project } from '../../shared/model'
import { HybridControls } from './HybridControls'
import { cap } from './usePageMatches'
import { scopes, type Scope } from './corpus'
import { forgetSearch, resultKey, type Result } from './continuation'
import type { useProjectSearch } from './useProjectSearch'

export function SearchControls({
  state,
  project: p,
  visit,
  searchAll,
}: {
  state: ReturnType<typeof useProjectSearch>
  project: Project
  visit: (row: Result) => void
  searchAll?: (q: string) => void
}) {
  const {
    q,
    setQ,
    scope,
    setScope,
    include,
    setInclude,
    selected,
    setSelected,
    advanced,
    configure,
    clear,
    confirmClear,
    hybrid,
    allowPdf,
    active,
    scan,
    pages,
    corpus,
    result,
    ready,
    reset,
    startOver,
    dirty,
    input,
    select,
  } = state
  return (
    <>
      <div className="row search-controls">
        <input
          className="field fill"
          type="search"
          aria-label="搜索项目内容"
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
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && result.length && !hybrid.pending) {
              e.preventDefault()
              visit(result.find((row) => state.current === resultKey(row)) ?? result[0])
            }
          }}
        />
        <select
          className="field"
          aria-label="检索范围"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value as Scope)
            reset()
            scan.resume()
          }}
        >
          {Object.entries(scopes).map(([id, label]) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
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
                {scan.limited ? ' · 范围过大，请指定原件' : ''}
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
