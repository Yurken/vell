import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useState } from 'react'
import { ArrowUpRight, FileUp, ListChecks } from 'lucide-react'
import type { Project, Place } from '../../shared/model'
import type { Hit } from './shared'
import { TabIcon } from './Navigation'
import { recentPlaces, pendingChecks } from './recentWork'
import { TaskPanel } from '../../shared/ui'
import './continuation.css'

export type ContinueProps = {
  project: Project
  pick: (hit: Hit) => void
  resume: (place: Place) => void
  choose: () => void
}
export function Continuation({ project, pick, resume, choose }: ContinueProps) {
  const [open, show] = useState(false)
  const [q, filter] = useState('')
  const recents = recentPlaces(project)
  const issues = pendingChecks(project)
  if (!recents.length && !issues.length)
    return (
      <button className="list-row" onClick={choose}>
        <FileUp /> 导入 PDF
      </button>
    )
  const matches = issues.filter((h) =>
    (h.title + h.category).toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
  )
  const close = () => {
    show(false)
    filter('')
  }
  return (
    <>
      <div className="row wrap home-title">
        <h2 className="fill">继续工作</h2>
        {!!issues.length && (
          <ToolbarIcon label={'待核对 ' + issues.length} count={issues.length} onClick={() => show(true)}>
            <ListChecks />
          </ToolbarIcon>
        )}
        <ToolbarIcon label="导入 PDF" onClick={choose}>
          <FileUp />
        </ToolbarIcon>
      </div>
      {recents.map(({ key, name, detail, place, kind, reading }) => (
        <div className="row home-place" key={key}>
          <button className="list-row home-recent fill" onClick={() => resume(place)}>
            <TabIcon id={place.tab} />
            <span className="fill cut" title={name}>
              {name}
            </span>
            <span className="muted cut" title={detail}>
              {[name !== kind ? kind : '', detail].filter(Boolean).join(' · ')}
            </span>
            <ArrowUpRight />
          </button>
          {reading && (
            <button className="link" title={name} onClick={() => resume(reading)}>
              继续第 {reading.page} 页
            </button>
          )}
        </div>
      ))}
      {open && (
        <TaskPanel title="待核对" onClose={close}>
          <input
            className="field"
            type="search"
            value={q}
            onChange={(e) => filter(e.target.value)}
            data-focus
            aria-label="筛选待核对事项"
            placeholder="意见、段落或实验"
          />
          <div className="results scroller">
            {matches.map((h, i) => (
              <button
                className="list-row home-recent"
                key={i}
                onClick={() => {
                  close()
                  pick(h)
                }}
              >
                <TabIcon id={h.tab} />
                <span className="fill cut">{h.title}</span>
                <span className="muted cut">{h.category}</span>
              </button>
            ))}
            {!matches.length && <p className="muted">没有匹配项</p>}
          </div>
        </TaskPanel>
      )}
    </>
  )
}
