import { useState } from 'react'
import { ArrowUpRight, Plus } from 'lucide-react'
import type { Project, Place } from '../../shared/model'
import type { Hit } from './shared'
import { TabIcon } from './Navigation'
import { recentPlaces, pendingChecks } from './recentWork'
import { Dialog } from '../../shared/ui'
import './continuation.css'

export type ContinueProps = {
  project: Project
  pick: (hit: Hit) => void
  resume: (place: Place) => void
  choose: () => void
}
export function Continuation({
  project,
  pick,
  resume,
  choose,
  activity,
}: ContinueProps & { activity: () => void }) {
  const [open, show] = useState(false)
  const [q, filter] = useState('')
  const recents = recentPlaces(project)
  const issues = pendingChecks(project)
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
          <button className="ghost" onClick={() => show(true)}>
            待核对 <span className="count">{issues.length}</span>
          </button>
        )}
        <button className="ghost" onClick={activity}>
          最近活动
        </button>
        <button className="btn" onClick={choose}>
          <Plus />
          导入 PDF
        </button>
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
        <Dialog title="待核对" onClose={close}>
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
        </Dialog>
      )}
    </>
  )
}
