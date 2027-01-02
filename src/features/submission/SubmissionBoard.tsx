import { useState } from 'react'
import type { Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { activeRounds } from './materials'
import { statuses } from './shared'
import { checklist } from './revisions'

type Props = { project: Project; select: (id: string) => void; close: () => void }
export function SubmissionBoard({ project, select, close }: Props) {
  const [filter, set] = useState('')
  const [all, show] = useState(false)
  const rows = activeRounds(project, all, filter)
  const today = new Date().toLocaleDateString('sv-SE')
  return (
    <TaskPanel placement="wide" title="投稿看板" onClose={close}>
      <div className="row wrap">
        <input
          type="search"
          className="field fill"
          aria-label="筛选投稿"
          placeholder="刊会、文稿或状态"
          value={filter}
          onChange={(e) => set(e.target.value)}
        />
        <label className="row">
          <input type="checkbox" checked={all} onChange={(e) => show(e.target.checked)} />
          含已归档
        </label>
      </div>
      <div className="scroller">
        {statuses.map((status) => {
          const items = rows.filter(({ s }) => s.status === status)
          if (!items.length) return null
          return (
            <section key={status} className="sub-column">
              <strong>
                {status} · {items.length}
              </strong>
              {items.map(({ s, archived, title }) => {
                const open = s.comments.filter((c) => !c.resolved).length
                const checks = checklist(s)
                const late =
                  !archived && s.deadline && s.deadline < today && ['准备中', '返修'].includes(status)
                return (
                  <button className="list-row" key={s.id} onClick={() => select(s.id)}>
                    <span className="fill cut">
                      <span>
                        {s.venue} · 第 {s.round ?? 1} 轮
                      </span>
                      <span className="muted cut">{title}</span>
                    </span>
                    <span className="muted">
                      {archived
                        ? '已归档'
                        : open
                          ? open + ' 条待回复'
                          : checks.filter((r) => r.done).length + '/' + checks.length + ' 已核对'}
                    </span>
                    {s.deadline && (
                      <span className={late ? 'red' : 'muted'}>
                        {late ? '已过期 · ' : ''}
                        {s.deadline}
                      </span>
                    )}
                  </button>
                )
              })}
            </section>
          )
        })}
        {!rows.length && <p className="muted">没有匹配的投稿</p>}
      </div>
    </TaskPanel>
  )
}
