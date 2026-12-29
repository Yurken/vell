import type { VenueRow } from './directory'
import type { Destination, Navigation } from './venueHandoff'

type LinkProps = { navigation: Navigation; target: Destination; label: string; action: string }

function Link({ navigation, target, label, action }: LinkProps) {
  const { focus } = navigation
  const restore =
    focus && focus.kind === target.kind && focus.id === target.id && focus.venue === target.venue
  return (
    <button
      ref={restore ? navigation.restored : undefined}
      type="button"
      className="link venues-jump"
      aria-label={label}
      onClick={() => navigation.open(target)}
    >
      {action}
    </button>
  )
}

export function VenueEvidence({ row, navigation }: { row: VenueRow; navigation?: Navigation }) {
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
          {navigation && !work.papers.length && <span className="muted"> · 无本地 PDF</span>}
          {navigation &&
            work.papers.map((paper, n) => {
              const copy = work.papers.length > 1 ? ' · ' + (n + 1) + ' · ' + paper.name : ''
              return (
                <Link
                  key={paper.id}
                  navigation={navigation}
                  target={{ venue: row.key, kind: 'paper', id: paper.id }}
                  action={'打开 PDF' + copy}
                  label={'打开 PDF · ' + work.title + copy}
                />
              )
            })}
        </div>
      ))}
      {row.history.map(({ id, title, status, round }) => (
        <div key={id} className="venues-text">
          <span className="muted">
            {status} · 第 {round ?? 1} 轮 ·{' '}
          </span>
          {title}
          {navigation && (
            <Link
              navigation={navigation}
              target={{ venue: row.key, kind: 'submission', id }}
              action="查看投稿"
              label={'查看投稿 · ' + row.venue.name + ' · 第 ' + (round ?? 1) + ' 轮 · ' + title}
            />
          )}
        </div>
      ))}
    </>
  )
}
