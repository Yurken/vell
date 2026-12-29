import { Fragment, useMemo, useState } from 'react'
import { currentDraft, type Place, type Project, type Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { panelContent } from './contextPanelData'
import { panelLabels, type ContextMode } from './panelTabs'
import type { PanelRow } from './panelTypes'

function isCurrent(p: Project, target: PanelRow['target']) {
  if (!('hit' in target) || target.hit.tab !== p.view) return false
  const hit = target.hit
  if (hit.plotId) return hit.plotId === p.plotId
  if (hit.mindNodeId) return hit.mindMapId === p.mindMapId && hit.mindNodeId === p.mindNodeId
  if (hit.passage) return hit.draftId === p.draftId && hit.passage.blockId === currentDraft(p).cursor?.blockId
  if (!hit.checkItemId && hit.review?.commentId) {
    return hit.review.submissionId === p.review?.submissionId && hit.review.commentId === p.review.commentId
  }
  return false
}

const pageSize = 60

export default function ContextPanel({
  project,
  mode,
  pick,
  openSource,
  resume,
}: {
  project: Project
  mode: ContextMode
  pick: (hit: Hit) => void
  openSource: (source: Source) => void
  resume: (place: Place) => void
}) {
  const { rows, empty } = useMemo(() => panelContent(project, mode), [project, mode])
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const term = query.trim().toLowerCase()
  const matches = term
    ? rows.filter(({ title, detail, group }) =>
        [title, detail, group].some((value) => value?.toLowerCase().includes(term)),
      )
    : rows
  function open(target: PanelRow['target']) {
    if ('source' in target) openSource(target.source)
    else if ('place' in target) resume(target.place)
    else pick(target.hit)
  }
  return (
    <div className="scroller fill side-list context-list">
      {(rows.length > 8 || query) && (
        <input
          className="field"
          type="search"
          aria-label={'筛选' + panelLabels[mode]}
          placeholder={'筛选' + panelLabels[mode]}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(pageSize)
          }}
        />
      )}
      {!matches.length && <p className="muted">{term ? '没有匹配的条目' : empty}</p>}
      {matches.slice(0, limit).map((row, i) => (
        <Fragment key={row.id}>
          {row.group && row.group !== matches[i - 1]?.group && <h3 className="muted">{row.group}</h3>}
          <button
            className="list-row"
            aria-current={isCurrent(project, row.target) ? 'location' : undefined}
            onClick={() => open(row.target)}
          >
            <span className={mode === 'outline' || mode === 'checklist' ? 'fill row' : 'fill'}>
              <span className="context-title">{row.title}</span>
              {row.detail && <span className="muted">{row.detail}</span>}
            </span>
          </button>
        </Fragment>
      ))}
      {matches.length > limit && (
        <button className="link" onClick={() => setLimit(limit + pageSize)}>
          显示更多
        </button>
      )}
    </div>
  )
}
