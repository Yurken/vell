import type { Draft, Project, Submission } from '../../shared/model'
import { checkKey } from '../workspace/checkTrail'
import { useCheckResults } from '../workspace/useCheckResults'
import type { CheckControls } from '../workspace/useCheckTrail'
import { CheckItem } from '../writing/CheckItem'
import { archivedChecks, checks } from './materials'

type Props = {
  entry: Submission
  draft?: Draft
  project: Project
  locked: boolean
  trail: CheckControls
  close: () => void
}
export function PreparationChecks({ entry, draft, project, locked, trail, close }: Props) {
  const live = !locked && draft ? checks(project, draft) : []
  const items = live.flatMap((group) => group.items)
  const { root, rowProps } = useCheckResults(
    project,
    locked ? undefined : draft,
    items,
    trail.resume,
    entry.id,
  )
  const groups = locked && entry.snapshot ? archivedChecks(entry.snapshot) : live
  return (
    <>
      {locked && (
        <p className="muted">
          {entry.snapshot ? '按本轮送审稿核对，仅供查阅。' : '本轮未留存送审稿，无法核对。'}
        </p>
      )}
      {groups.length > 0 && (
        <div className="sub-audit" ref={root} tabIndex={-1}>
          {groups.map((group) => (
            <details key={group.label} open={!!group.items.length}>
              <summary>
                {group.label} · {group.items.length} 项待核对
              </summary>
              {group.items.map((hit, i) =>
                locked || 'archived' in hit ? (
                  <div className="list-row" key={i}>
                    <span className="fill cut">{hit.title}</span>
                    <span className="muted">{hit.category}</span>
                  </div>
                ) : (
                  <CheckItem
                    key={checkKey(hit)}
                    {...rowProps(hit)}
                    open={() => {
                      close()
                      trail.inspect(hit, items, entry.id)
                    }}
                  />
                ),
              )}
            </details>
          ))}
        </div>
      )}
    </>
  )
}
