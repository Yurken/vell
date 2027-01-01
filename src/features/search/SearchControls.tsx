import { SlidersHorizontal, RotateCcw, Sparkles } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { Project } from '../../shared/model'
import { HybridAction, HybridControls, HybridScope } from './HybridControls'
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
  const { q, advanced, configure, hybrid, reset, startOver, dirty, input } = state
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
        onChange={(e) => state.updateQuery(e.target.value)}
        onCompositionStart={() => state.setComposing(true)}
        onCompositionEnd={() => state.setComposing(false)}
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
        label="智能检索"
        title="智能检索 · 自动选择逐字查找或本机关键词排序"
        aria-pressed={state.automatic}
        onClick={state.toggleSmart}
      >
        <Sparkles />
      </IconButton>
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
  const missing = !!state.result.length && !!state.unmatchedIdentifiers?.length
  const showOrder = state.offerRanking || missing || state.quickHybrid
  const caution =
    !state.pending && !state.invalid && !!hybrid.items?.length && state.result.every((row) => row.matchCaution)
  function orderMessage() {
    if (missing) return '当前结果未匹配 ' + state.unmatchedIdentifiers?.join('、')
    if (hybrid.message) return hybrid.message
    if (hybrid.pending)
      return hybrid.progress ? '向量检索 ' + hybrid.progress + '/' + hybrid.total + ' 段' : '正在检索…'
    if (hybrid.progress) return '已按混合检索结果排序'
    if (hybrid.items) return state.numeric ? '已按完整数值匹配' : '已按关键词排序'
    if (!state.result.length) return '可在本机按关键词查找相关片段'
    if (state.numeric) return '逐字查找可能只匹配数值的一部分'
    return state.identifier ? '逐字查找可能匹配更长的编号' : '逐字查找'
  }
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
          keywords={state.keywords}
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
      {(showOrder || caution) && (
        <div className="row search-order">
          <div className="hint fill">
            <span role="status">
              {showOrder && orderMessage()}
              {showOrder && caution && ' · '}
              {caution && '正文匹配的关键词较少，请核对原文。'}
            </span>
            {state.quickHybrid && !hybrid.pending && (
              <p id="hybrid-scope">
                <HybridScope corpus={corpus} />
                {state.keywords.length !== corpus.length && 'LaTeX 附属文件、导言和文末源码仅参与关键词排序。'}
              </p>
            )}
          </div>
          {state.offerRanking && (
            <button className="ghost" onClick={state.toggleRanking} disabled={!hybrid.items && !!hybrid.message}>
              {hybrid.items ? '返回逐字查找' : '关键词排序'}
            </button>
          )}
          {state.quickHybrid && (
            <HybridAction hybrid={hybrid} q={state.query} corpus={corpus} ready={!!ready} />
          )}
        </div>
      )}
    </>
  )
}
