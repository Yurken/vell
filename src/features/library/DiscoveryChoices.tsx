import { useState } from 'react'
import { uid } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { Decisions } from './MergeFields'
import { mergeBlocker, fields } from './merge'
import { citationKey, statusLabels, type ImportRow, type Entry } from './records'
import { inScope, resultAccess, scopeLabels } from './feedScope'
import { type ChoicesProps, useChoices } from './useChoices'
import type { Candidate, DiscoveryScope } from './types'

const importLabels = { paper: '已有全文', candidate: '已在书目', duplicate: '重复', incomplete: '缺少题名' }

export function Choices(
  props: ChoicesProps & {
    openPaper?: (paperId: string) => void
    resolve?: (row: ImportRow, query?: string) => void
  },
) {
  const { edit, notify, feed, previous, onCancel } = props
  const {
    rows,
    unread,
    visible,
    eligible,
    unreadHere,
    selected,
    added,
    all,
    arrivals,
    scope,
    pages,
    page,
    add,
    changeSelection,
    setScope,
    setPage,
    read,
  } = useChoices(props)
  const [review, setReview] = useState<{ a: Entry; b: Candidate }>()
  const start = page * 25
  if (!rows.length)
    return (
      <div className="muted" role="status">
        未找到相关文献。
      </div>
    )

  function recordRow(row: ImportRow, index: number) {
    const { item, status, screening, existing } = row
    const id = citationKey(item)
    const checked = status === 'new' && selected.has(id)
    const access = scopeLabels[resultAccess(row)]
    const abstract = item.abstract || existing?.abstract
    return (
      <div className="list-row lib-choice" key={id + '-' + index}>
        <input
          type="checkbox"
          className="lib-select"
          disabled={status !== 'new'}
          aria-label={item.title || '无标题'}
          checked={checked}
          onChange={() => changeSelection([row], !checked)}
        />
        <div className="fill">
          {arrivals.has(id) && <span className="lib-new good">新出现</span>}
          <strong>{item.title || '无标题'}</strong>
          <div className="lib-meta">
            {[item.authors, item.venue, item.year, item.doi].filter(Boolean).join(' · ')}
          </div>
          {screening && (
            <div className="lib-meta">
              {statusLabels[screening.status]}
              {screening.reason && ' · ' + screening.reason}
            </div>
          )}
          {abstract && (
            <details className="lib-excerpts">
              <summary>{item.abstract ? '摘要' : '项目摘要'}</summary>
              <p>{abstract}</p>
            </details>
          )}
        </div>
        <div className="lib-state">
          <span className="lib-meta">{status === 'new' ? access : importLabels[status]}</span>
          {status === 'candidate' && <span className="lib-meta">{access}</span>}
          {props.resolve && (status === 'candidate' || status === 'new' || status === 'paper') ? (
            <button className="link" onClick={() => props.resolve?.(row, feed?.query)}>
              {status === 'paper' ? '打开全文' : '补充全文'}
            </button>
          ) : (
            status === 'paper' &&
            existing &&
            props.openPaper && (
              <button className="link" onClick={() => props.openPaper?.(existing.id)}>
                打开全文
              </button>
            )
          )}
          {feed && (
            <button
              className={'link' + (unread.has(id) ? '' : ' muted')}
              aria-label={(unread.has(id) ? '标为已读' : '标为未读') + ' · ' + item.title}
              onClick={() => read([id], unread.has(id))}
            >
              {unread.has(id) ? '未读' : '已读'}
            </button>
          )}
          {!onCancel &&
            existing &&
            !mergeBlocker(existing, { ...item, id: 'preview' }) &&
            [...fields, 'tags' as const].some((key) => item[key] && item[key] !== existing[key]) && (
              <button className="link" onClick={() => setReview({ a: existing, b: { ...item, id: uid() } })}>
                核对字段
              </button>
            )}
        </div>
      </div>
    )
  }
  return (
    <>
      {review && (
        <Dialog title="核对书目" onClose={() => setReview(undefined)}>
          <Decisions {...review} edit={edit} notify={notify} close={() => setReview(undefined)} incoming />
        </Dialog>
      )}
      <div className="row wrap lib-watch">
        {feed && (
          <select
            className="field"
            aria-label="结果范围"
            value={scope}
            onChange={(e) => setScope(e.target.value as DiscoveryScope)}
          >
            {(Object.keys(scopeLabels) as DiscoveryScope[]).map((key) => (
              <option key={key} value={key}>
                {scopeLabels[key]} · {rows.filter((row) => inScope(row, key, unread)).length}
              </option>
            ))}
          </select>
        )}
        <span className="muted fill">
          {!feed && '共 ' + rows.length + ' 条 · '}可加入 {eligible.length} 条
          {previous && ' · 新出现 ' + arrivals.size + ' 条'}
        </span>
        {feed && !!unreadHere.length && (
          <button className="ghost" onClick={() => read(unreadHere)}>
            本范围标为已读
          </button>
        )}
        {eligible.length > 0 && (
          <button className="ghost" onClick={() => changeSelection(eligible, !all)}>
            {all ? '取消全选' : '全选可加入项'}
          </button>
        )}
      </div>
      <div className="lib-options" key={scope + page}>
        {!visible.length && <span className="muted">当前范围内没有文献。</span>}
        {visible.slice(start, start + 25).map(recordRow)}
      </div>
      <div className="row wrap">
        {pages > 1 && (
          <>
            <button className="ghost" disabled={!page} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button className="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
              下一页
            </button>
          </>
        )}
        <div className="fill" />
        {onCancel ? (
          <button className="btn" onClick={onCancel}>
            取消
          </button>
        ) : (
          !!added.length && (
            <button className="btn" onClick={() => add(true)}>
              加入并对比
            </button>
          )
        )}
        <button className="btn primary" disabled={!added.length} onClick={() => add(false)}>
          加入项目 · {added.length}
        </button>
      </div>
    </>
  )
}
