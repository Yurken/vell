import { useMemo, useState } from 'react'
import { matchRecords, type RecordItem } from './reviewEvidence'
type Props = {
  rows: RecordItem[]
  kind: RecordItem['kind']
  query: string
  all: boolean
  selected?: RecordItem
  choose: (row?: RecordItem) => void
  track?: (row: RecordItem) => void
  open: (row: RecordItem) => void
}
export function ReviewMatches({ rows, kind, query, all, selected, choose, open, track }: Props) {
  const [limit, more] = useState(5)
  const ranked = useMemo(() => matchRecords(rows, query, all), [rows, query, all])
  const visible = ranked.slice(0, limit)
  const hidden = !!selected && !ranked.some((x) => x.row.id === selected.id)
  if (selected && !visible.some((x) => x.row.id === selected.id))
    visible.unshift({ row: selected, matches: [], score: 0 })
  const run = kind === '实验'
  return (
    <section className="sub-matches" aria-label={run ? '实验记录' : '投稿文稿段落'}>
      <div className="row">
        <h3 className="fill">
          {run ? '实验' : '投稿文稿'} · {ranked.length + Number(hidden)}
        </h3>
        {selected && (
          <button className="link" aria-label={'取消选择' + kind} onClick={() => choose(undefined)}>
            取消选择
          </button>
        )}
      </div>
      {visible.map(({ row, matches }) => {
        const title = row.displayTitle ?? row.title
        const fields = row.conditions?.filter((c) => c.requested || matches.includes(c.label)) ?? []
        const state = row.metric ? '指标汇总 · ' + row.metric : row.available ? '' : row.state
        const keywords = matches.filter((word) => !fields.some((c) => c.label === word))
        return (
          <div key={row.id} className="stack sub-record">
            <div className="row wrap">
              <label className="row fill">
                <input
                  type="radio"
                  name={'review-' + kind}
                  aria-label={'选择' + kind + ' · ' + title}
                  disabled={!row.available}
                  checked={selected?.id === row.id}
                  onChange={(e) => choose(e.target.checked ? row : undefined)}
                />
                <span className="fill">{title}</span>
              </label>
              {row.linked ? (
                <span className="sub-done">已关联</span>
              ) : (
                row.available && <span className="muted">可关联</span>
              )}
              {row.track && track && (
                <button className="link" onClick={() => track(row)}>
                  {row.track === '计划中' ? '跟踪计划' : '跟踪复跑'}
                </button>
              )}
              <button className="link" onClick={() => open(row)}>
                {run ? '查看记录' : '定位段落'}
              </button>
            </div>
            {row.text && <p className="sub-record-body">{row.text}</p>}
            {!!fields.length && (
              <p className="sub-record-conditions">
                {fields.map((field) => (
                  <span key={field.key} title={field.label}>
                    {field.key === 'seed' ? '种子' : field.label} {field.value}
                  </span>
                ))}
              </p>
            )}
            {(state || keywords.length > 0) && (
              <span className="muted">
                {[state, keywords.length ? '命中 · ' + keywords.slice(0, 3).join('、') : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            {!!row.missing.length && <span>未记录 · {row.missing.join('、')}</span>}
          </div>
        )
      })}
      {!visible.length && (
        <p className="muted">{!rows.length ? (run ? '暂无实验记录' : '暂无正文') : '未匹配到关键词'}</p>
      )}
      {ranked.length > limit && (
        <button className="ghost" onClick={() => more(limit + 10)}>
          显示更多{kind}
        </button>
      )}
    </section>
  )
}
