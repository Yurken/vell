import { useState } from 'react'
import type { Project, EditProject, Source } from '../../shared/model'
import { Cite } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { VersionDialog } from '../writing/VersionDialog'
import type { Moment } from './timeline'

type Props = {
  project: Project
  rows: Moment[]
  edit: EditProject
  pick: (hit: Hit) => void
  openSource: (s: Source) => void
}
const day = (time: number) =>
  new Date(time).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
const hours = (time: number) =>
  new Date(time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
export function Timeline({ project, rows, edit, pick, openSource }: Props) {
  const [viewing, select] = useState<Moment>()
  const [count, show] = useState(60)
  const draft = project.drafts.find((d) => d.id === viewing?.hit.draftId)
  return (
    <div className="evidence-time">
      {rows.slice(0, count).map((row, i) => {
        const { at, hit, sources } = row
        const today = day(at)
        const source = project.evidenceFilter
          ? sources.find((s) => s.paperId === project.evidenceFilter)
          : sources.length === 1
            ? sources[0]
            : undefined
        return (
          <div key={i}>
            {(!i || day(rows[i - 1].at) !== today) && <h3>{today}</h3>}
            <div className="moment">
              <time dateTime={new Date(at).toISOString()}>{hours(at)}</time>
              <div>
                <span className="muted">{hit.category}</span>
                <button className="link" onClick={() => (row.version ? select(row) : pick(hit))}>
                  {hit.title || '查看记录'}
                </button>
                {row.detail && <p>{row.detail}</p>}
                {source && <Cite project={project} source={source} onOpen={openSource} />}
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
        <VersionDialog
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
