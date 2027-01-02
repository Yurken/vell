import { useMemo, useState } from 'react'
import type { HistoricalReviewRound, EditProject, Submission } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { bringReview, findReviews } from './reviewHistory'

const verdicts = new Map([
  ['accept', '建议接收'],
  ['minor_revision', '建议小修'],
  ['major_revision', '建议大修'],
  ['reject', '建议拒稿'],
  ['pending', '待定'],
])

function Decisions({ round }: { round: HistoricalReviewRound }) {
  const decisions = round.decisions.map((item) => (
    <div className="row wrap" key={item.id}>
      {item.rawRound && <span>原轮次 · {item.rawRound}</span>}
      <strong title={item.verdict}>{verdicts.get(item.verdict) || item.verdict || '未记录结论'}</strong>
      {item.receivedAt && <span className="muted">收到于 {item.receivedAt}</span>}
    </div>
  ))
  if (!round.number)
    return (
      <>
        <span className="hint">轮次缺失或无效，意见与结论分开保留。</span>
        {!!decisions.length && (
          <details>
            <summary>未关联的结论 · {decisions.length}</summary>
            {decisions}
          </details>
        )}
      </>
    )
  if (!decisions.length) return <span className="muted">未记录结论</span>
  return (
    <>
      {decisions.length > 1 && <span className="red">该轮有多条结论，需核对。</span>}
      {decisions}
    </>
  )
}

type Props = {
  submission: Submission
  edit: EditProject
  rounds: HistoricalReviewRound[]
  originalId?: string
  locked: boolean
  close: () => void
}
export default function ReviewHistoryDialog({ submission, edit, rounds, originalId, locked, close }: Props) {
  const [query, search] = useState('')
  const [failed, fail] = useState(false)
  const [selected, select] = useState(
    () => rounds.find((r) => originalId && r.comments.some((c) => c.id === originalId)) ?? rounds[0],
  )
  const [id, choose] = useState(originalId)
  const filtered = useMemo(() => findReviews(rounds, query), [rounds, query])
  const round = filtered.find((r) => r.number === selected.number) ?? filtered[0]
  const current = round?.comments.find((c) => c.id === id) ?? round?.comments[0]
  const used = current && submission.comments.some((c) => c.historicalCommentId === current.id)
  function open() {
    let ok = false
    edit((p) => {
      ok = bringReview(p, submission.id, current.id)
    })
    if (ok) close()
    else fail(true)
  }
  return (
    <TaskPanel title="历史审稿" onClose={close}>
      <div className="stack sub-copy">
        <div className="hint">旧库未区分模拟审稿与正式审稿，原记录只读。</div>
        <input
          className="field"
          type="search"
          aria-label="搜索历史审稿"
          placeholder="搜索审稿人、意见或回复"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {!round ? (
          <div className="muted">未找到匹配的意见。</div>
        ) : (
          <>
            <select
              className="field"
              aria-label="历史轮次"
              value={round.number ?? 0}
              onChange={(e) => {
                select(filtered[e.target.selectedIndex])
                choose(undefined)
              }}
            >
              {filtered.map((r) => (
                <option key={r.number ?? 0} value={r.number ?? 0}>
                  {r.number ? '第 ' + r.number + ' 轮' : '轮次待核对'} · {r.comments.length} 条意见
                </option>
              ))}
            </select>
            <Decisions round={round} />
            {!current ? (
              <div className="muted">该轮未记录意见。</div>
            ) : (
              <>
                {round.comments.length > 1 && (
                  <select
                    className="field"
                    aria-label="历史意见"
                    value={current.id}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {round.comments.map((item, i) => (
                      <option key={item.id} value={item.id}>
                        {i + 1} · {item.reviewer} {item.text.slice(0, 64)}
                      </option>
                    ))}
                  </select>
                )}
                <div className="row wrap">
                  <strong className="fill">{current.reviewer || '未记录审稿人'}</strong>
                  {current.rawRound && <span>原轮次 · {current.rawRound}</span>}
                  <span className={current.resolved ? 'sub-done' : 'muted'}>
                    {current.resolved ? '原记录已处理' : '原记录未处理'}
                  </span>
                </div>
                <blockquote className="sub-text">{current.text || '未记录意见正文'}</blockquote>
                <strong>原回复</strong>
                <p className="quote">{current.reply || '未记录回复'}</p>
                {(used || (!locked && current.text.trim())) && (
                  <div className="actions">
                    {used ? (
                      <button className="btn" onClick={open}>
                        查看本轮意见
                      </button>
                    ) : (
                      <button className="btn primary" onClick={open}>
                        仅带入意见原文
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
        {failed && (
          <div role="alert" className="red">
            投稿或原意见已变化，请重新打开历史审稿。
          </div>
        )}
      </div>
    </TaskPanel>
  )
}
