import { Dialog } from '../../shared/ui'
import { reasons, type VenueRow } from './directory'
import { kindLabels } from './shared'
import type { Venue } from './types'

export function Deadline({ venue, today }: { venue: Venue; today: string }) {
  if (!venue.deadline) return null
  const expired = venue.deadline < today
  return (
    <span className={expired ? 'red' : ''} title={expired ? '选择时不带入已过截止日' : undefined}>
      {venue.deadline === today ? '今日截止' : expired ? '已截止' : '截止'} {venue.deadline}
    </span>
  )
}

function Source({ venue }: { venue: Venue }) {
  return (
    <input
      className="field"
      aria-label={'来源网址 · ' + venue.name}
      value={venue.url}
      readOnly
      title={venue.url}
      onFocus={(e) => e.currentTarget.select()}
    />
  )
}

function Evidence({ row }: { row: VenueRow }) {
  return (
    <>
      {row.works.map((work, i) => (
        <div key={i} className="venues-text">
          <span>
            {work.title}
            {work.year && '（' + work.year + '）'}
          </span>
          {work.cited && <span className="blue"> · 现稿引用</span>}
          {work.included && <span className="muted"> · 已纳入</span>}
        </div>
      ))}
      {row.history.map(({ title, status, round }, index) => (
        <div key={index} className="venues-text">
          <span className="muted">
            {status} · {round ? '第 ' + round + ' 轮 · ' : ''}
          </span>
          {title}
        </div>
      ))}
    </>
  )
}

export function Details({ row }: { row: VenueRow }) {
  const { venue } = row
  const reason = reasons(row)
  if (!reason && !venue.note && !venue.url) return null
  return (
    <details className="venues-evidence">
      <summary>
        {reason || [venue.note && '备注', venue.url && '来源网址'].filter(Boolean).join(' · ')}
      </summary>
      <div className="stack">
        {venue.note && <span className="venues-text">{venue.note}</span>}
        {venue.url && <Source venue={venue} />}
        <Evidence row={row} />
      </div>
    </details>
  )
}

type Props = {
  rows: VenueRow[]
  today: string
  choose: (venue: Venue) => void
  close: () => void
}

export function VenueComparison({ rows, today, choose, close }: Props) {
  return (
    <Dialog title="刊会比较" onClose={close}>
      <div className="venues-comparison" tabIndex={0} role="region" aria-label="刊会比较表">
        <table>
          <thead>
            <tr>
              <th scope="col">刊会</th>
              {rows.map(({ key, venue }) => (
                <th key={key} scope="col">
                  {venue.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">类型</th>
              {rows.map(({ key, venue }) => (
                <td key={key}>{venue.kind ? kindLabels[venue.kind] : '未分类'}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">截止日期</th>
              {rows.map(({ key, venue }) => (
                <td key={key}>{venue.deadline ? <Deadline venue={venue} today={today} /> : '未填写'}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">项目依据</th>
              {rows.map((row) => (
                <td key={row.key}>
                  {reasons(row) ? (
                    <details className="venues-evidence">
                      <summary>{reasons(row)}</summary>
                      <div className="stack">
                        <Evidence row={row} />
                      </div>
                    </details>
                  ) : (
                    '—'
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">备注</th>
              {rows.map(({ key, venue }) => (
                <td key={key} className="venues-text">
                  {venue.note || '—'}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">来源网址</th>
              {rows.map(({ key, venue }) => (
                <td key={key}>
                  <span className="venues-address">{venue.url || '—'}</span>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">投稿目标</th>
              {rows.map(({ key, venue }) => (
                <td key={key}>
                  <button className="btn" aria-label={'选择 · ' + venue.name} onClick={() => choose(venue)}>
                    选择
                  </button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Dialog>
  )
}
