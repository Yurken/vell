import { useMemo, useState } from 'react'
import { uid } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { Decisions } from './MergeFields'
import { mergeBlocker, fields } from './merge'
import {
  accessLabel,
  addCandidates,
  previewRecords,
  citationKey,
  statusLabels,
  type ImportRow,
  type Entry,
} from './records'
import type { LibraryProps } from './shared'
import type { Citation, Candidate } from './types'
type Props = Pick<LibraryProps, 'project' | 'edit' | 'notify'> & { onClose: () => void }

const importLabels = { paper: '已有全文', candidate: '已在书目', duplicate: '重复', incomplete: '缺少题名' }

export function Choices({
  project,
  edit,
  notify,
  records,
  onClose,
  local,
  previous,
}: Props & { records: Citation[]; local: boolean; previous?: Set<string> }) {
  const rows = useMemo(() => previewRecords(project, records), [project, records])
  const arrivals = new Set<number>()
  if (previous) {
    const known = new Set(previous)
    rows.forEach(({ item, status }, i) => {
      if (status === 'incomplete' || status === 'duplicate') return
      const key = citationKey(item)
      if (!known.has(key)) arrivals.add(i)
      known.add(key)
    })
  }
  const [page, setPage] = useState(0)
  const [review, setReview] = useState<{ a: Entry; b: Candidate }>()
  const [selected, setSelected] = useState(
    () => new Set(local ? rows.flatMap((r, i) => (r.status === 'new' ? [i] : [])) : []),
  )
  const added = rows.filter((r, i) => r.status === 'new' && selected.has(i))
  const fresh = rows.filter((r) => r.status === 'new').length
  const start = page * 25
  if (!rows.length)
    return (
      <div className="muted" role="status">
        未找到相关文献。
      </div>
    )
  function add() {
    let count = 0
    edit((p) => {
      count = addCandidates(
        p,
        added.map((r) => r.item),
      )
    })
    notify('已加入 ' + count + ' 条书目')
    onClose()
  }
  function recordRow({ item, status, screening, existing }: ImportRow, index: number) {
    const checked = status === 'new' && selected.has(index)
    return (
      <div className="list-row lib-choice" key={index}>
        <input
          type="checkbox"
          className="lib-select"
          disabled={status !== 'new'}
          aria-label={item.title || '无标题'}
          checked={checked}
          onChange={() => {
            const next = new Set(selected)
            if (checked) next.delete(index)
            else next.add(index)
            setSelected(next)
          }}
        />
        <div className="fill">
          {arrivals.has(index) && <span className="lib-new good">新出现</span>}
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
          {item.abstract && (
            <details className="lib-excerpts">
              <summary>摘要</summary>
              <p>{item.abstract}</p>
            </details>
          )}
        </div>
        <div className="lib-state">
          <span className="lib-meta">{status === 'new' ? accessLabel(item) : importLabels[status]}</span>
          {existing &&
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
  const all = fresh > 0 && added.length === fresh
  return (
    <>
      {review && (
        <Dialog title="核对书目" onClose={() => setReview(undefined)}>
          <Decisions {...review} edit={edit} notify={notify} close={() => setReview(undefined)} incoming />
        </Dialog>
      )}
      <div className="row">
        <span className="muted fill">
          共 {rows.length} 条 · 可加入 {fresh} 条{previous && ' · 新出现 ' + arrivals.size + ' 条'}
        </span>
        {fresh > 0 && (
          <button
            className="ghost"
            onClick={() =>
              setSelected(new Set(all ? [] : rows.flatMap((r, i) => (r.status === 'new' ? [i] : []))))
            }
          >
            {all ? '取消全选' : '全选可加入项'}
          </button>
        )}
      </div>
      <div className="lib-options" key={page}>
        {rows.slice(start, start + 25).map((row, i) => recordRow(row, start + i))}
      </div>
      <div className="row">
        {rows.length > 25 && (
          <>
            <button className="ghost" disabled={!page} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <span>
              {page + 1} / {Math.ceil(rows.length / 25)}
            </span>
            <button className="ghost" disabled={start + 25 >= rows.length} onClick={() => setPage(page + 1)}>
              下一页
            </button>
          </>
        )}
        <div className="fill" />
        <button className="btn primary" disabled={!added.length} onClick={add}>
          加入项目 · {added.length}
        </button>
      </div>
    </>
  )
}
