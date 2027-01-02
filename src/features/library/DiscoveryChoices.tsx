import { useState } from 'react'
import { AdjacentPdfs } from './AdjacentPdfs'
import type { EvidenceTarget } from '../research/planEvidence'
import { DiscoveryRecord } from './DiscoveryRecord'
import type { ResultsPosition } from './discoveryResume'
import { TaskPanel } from '../../shared/ui'
import { Decisions } from './MergeFields'
import { citationKey, type ImportRow, type Entry } from './records'
import { inScope, scopeLabels } from './feedScope'
import { type ChoicesProps, useChoices } from './useChoices'
import type { Candidate, DiscoveryScope } from './types'

export function Choices(
  props: ChoicesProps & {
    target?: EvidenceTarget
    resolve?: (row: ImportRow, position: ResultsPosition, query?: string) => void
  },
) {
  const { edit, notify, feed, previous, onCancel } = props
  const state = useChoices(props)
  const {
    rows,
    list,
    unread,
    visible,
    eligible,
    unreadHere,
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
  } = state
  const [review, setReview] = useState<{ a: Entry; b: Candidate }>()
  const [matching, setMatching] = useState(false)
  const [paired, setPaired] = useState(false)
  const start = page * 25
  if (!rows.length)
    return (
      <div className="muted" role="status">
        未找到相关文献。
      </div>
    )

  return (
    <>
      {review && (
        <TaskPanel placement="wide" title="核对书目" onClose={() => setReview(undefined)}>
          <Decisions {...review} edit={edit} notify={notify} close={() => setReview(undefined)} incoming />
        </TaskPanel>
      )}
      {matching && (
        <AdjacentPdfs
          key={props.project.id}
          {...props}
          rows={rows}
          added={added}
          close={(linked) => {
            if (linked) setPaired(true)
            setMatching(false)
          }}
        />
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
        {props.local && (added.length > 0 || rows.some((r) => r.status === 'candidate')) && (
          <button className="ghost" onClick={() => setMatching(true)}>
            匹配 PDF
          </button>
        )}
        {eligible.length > 0 && (
          <button className="ghost" onClick={() => changeSelection(eligible, !all)}>
            {all ? '取消全选' : '全选可加入项'}
          </button>
        )}
      </div>
      <div ref={list} className="lib-options" key={scope + page}>
        {!visible.length && <span className="muted">当前范围内没有文献。</span>}
        {visible.slice(start, start + 25).map((row, i) => (
          <DiscoveryRecord
            key={citationKey(row.item) + '-' + i}
            row={row}
            state={state}
            localOnly={!!onCancel}
            feed={feed}
            resolve={props.resolve}
            review={setReview}
          />
        ))}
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
          <button className="btn" onClick={paired ? props.onClose : onCancel}>
            {paired ? '完成' : '取消'}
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
