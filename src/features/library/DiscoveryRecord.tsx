import { uid } from '../../shared/model'
import { mergeBlocker, fields } from './merge'
import { citationKey, statusLabels, type ImportRow, type Entry } from './records'
import { resultAccess, scopeLabels } from './feedScope'
import { sameBib } from './bibMetadata'
import type { useChoices } from './useChoices'
import type { ResultsPosition } from './discoveryResume'
import type { Candidate, DiscoveryFeed } from './types'

const importLabels = {
  paper: '已有全文',
  candidate: '已在书目',
  duplicate: '重复',
  incomplete: '缺少题名',
  review: '需核对',
}
export function DiscoveryRecord({
  row,
  state,
  localOnly,
  feed,
  resolve,
  review,
}: {
  row: ImportRow
  state: ReturnType<typeof useChoices>
  localOnly: boolean
  feed?: DiscoveryFeed
  resolve?: (row: ImportRow, position: ResultsPosition, query?: string) => void
  review: (pair: { a: Entry; b: Candidate }) => void
}) {
  const { selected, arrivals, changeSelection, unread, read, position } = state
  const { item, status, screening, existing } = row
  const id = citationKey(item)
  const checked = status === 'new' && selected.has(id)
  const access = scopeLabels[resultAccess(row)]
  const abstract = item.abstract || existing?.abstract
  return (
    <div className="list-row lib-choice">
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
          {[item.authors, item.venue, item.year, item.doi, item.bib && '@' + item.bib.type]
            .filter(Boolean)
            .join(' · ')}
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
        {resolve &&
          (status === 'candidate' ||
            status === 'new' ||
            status === 'review' ||
            (!localOnly && status === 'paper')) && (
            <button className="link" onClick={() => resolve(row, position(id), feed?.query)}>
              {status === 'review' ? '核对书目' : status === 'paper' ? '打开全文' : '补充全文'}
            </button>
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
        {!localOnly &&
          existing &&
          !mergeBlocker(existing, { ...item, id: 'preview' }) &&
          ((item.bib && !sameBib(item.bib, existing.bib)) ||
            [...fields, 'tags' as const].some((key) => item[key] && item[key] !== existing[key])) && (
            <button className="link" onClick={() => review({ a: existing, b: { ...item, id: uid() } })}>
              核对字段
            </button>
          )}
      </div>
    </div>
  )
}
