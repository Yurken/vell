import { useState } from 'react'
import type { Project, EditProject, Source } from '../../shared/model'
import { Cite } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { anchorKey } from '../reader/annotations'
import { DraftVersions } from '../writing/DraftVersions'
import type { Moment } from './timeline'

type Props = {
  project: Project
  rows: Moment[]
  edit: EditProject
  pick: (hit: Hit) => void
  openSource: (s: Source) => void
}
const day = (time?: number) =>
  time
    ? new Date(time).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
    : '时间未记录'
const hours = (time: number) =>
  new Date(time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })

function MomentSources({
  project,
  row,
  openSource,
}: Pick<Props, 'project' | 'openSource'> & { row: Moment }) {
  const [expanded, expand] = useState(false)
  const anchors = new Map<string, Source>()
  for (const s of row.sources)
    if (!project.evidenceFilter || s.paperId === project.evidenceFilter) anchors.set(anchorKey(s), s)
  const render = ([key, source]: [string, Source]) => {
    const reference = row.references?.get(source.paperId)
    return (
      <Cite
        key={key}
        project={project}
        source={source}
        title={reference?.title}
        reference={reference}
        onOpen={openSource}
      />
    )
  }
  const items = Array.from(anchors)
  return (
    <>
      {items.slice(0, 2).map(render)}
      {items.length > 2 && (
        <details onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>另 {items.length - 2} 处引用</summary>
          {expanded && items.slice(2).map(render)}
        </details>
      )}
    </>
  )
}

export function Timeline({ project, rows, edit, pick, openSource }: Props) {
  const [viewing, select] = useState<Moment>()
  const [count, show] = useState(60)
  const draft = project.drafts.find((d) => d.id === viewing?.hit.draftId)
  return (
    <div className="evidence-time">
      {rows.slice(0, count).map((row, i) => {
        const { at, hit } = row
        const today = day(at)
        return (
          <div key={i}>
            {(!i || day(rows[i - 1].at) !== today) && <h3>{today}</h3>}
            <div className="moment">
              {at ? <time dateTime={new Date(at).toISOString()}>{hours(at)}</time> : <span />}
              <div>
                <span className="muted">{hit.category}</span>
                <button className="link" onClick={() => (row.version ? select(row) : pick(hit))}>
                  {hit.title || '查看记录'}
                </button>
                {row.detail && <p>{row.detail}</p>}
                <MomentSources project={project} row={row} openSource={openSource} />
              </div>
            </div>
          </div>
        )
      })}
      {rows.length > count && (
        <button className="ghost" onClick={() => show(count + 60)}>
          显示更早的活动
        </button>
      )}
      {!rows.length && <p className="muted">没有匹配的活动</p>}
      {draft && viewing?.version && (
        <DraftVersions
          project={project}
          draft={draft}
          edit={edit}
          pick={pick}
          initial={viewing.version}
          onClose={() => select(undefined)}
        />
      )}
    </div>
  )
}
