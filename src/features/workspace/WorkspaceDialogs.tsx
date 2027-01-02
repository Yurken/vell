import { useState, useMemo, useRef } from 'react'
import { BookOpen, Check } from 'lucide-react'
import type { Workspace } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { filterProjects, projectNames } from './projectNames'
import { projectPosition } from './recentPosition'
import type { useProjectSwitch } from './useProjectSwitch'
import './projects.css'

type Props = { workspace: Workspace; actions: ReturnType<typeof useProjectSwitch>; onClose: () => void }

export function ProjectDialog({
  workspace: { projects, active },
  actions: { create, activate, blocked },
  onClose,
}: Props) {
  const [name, setName] = useState('')
  const [query, filter] = useState('')
  const [current, select] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const names = useMemo(() => projectNames(projects), [projects])
  const positions = useMemo(() => new Map(projects.map((p) => [p.id, projectPosition(p)])), [projects])
  const results = filterProjects(projects, names, query)
  const searchable = projects.length > 1
  const index = Math.min(current, results.length - 1)
  function move(delta: number) {
    if (!results.length) return
    const next = (index + delta + results.length) % results.length
    select(next)
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <TaskPanel placement="top" title="项目" onClose={onClose}>
      {searchable && (
        <input
          type="search"
          aria-label="查找项目"
          className="field"
          placeholder="查找项目"
          data-focus
          autoComplete="off"
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !results.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              move(e.key === 'ArrowDown' ? 1 : -1)
            }
            if (e.key === 'Enter' && !blocked) {
              e.preventDefault()
              activate(results[index].id)
            }
          }}
        />
      )}
      <div className="scroller results project-list" ref={list}>
        {results.map((item, i) => {
          const position = positions.get(item.id)
          const display = names.get(item.id) ?? item.name
          const canContinue = item.view === 'home' && !!position
          return (
            <div
              key={item.id}
              className="row project-row"
              aria-current={searchable && i === index ? 'location' : undefined}
            >
              <button
                className="list-row fill"
                aria-label={display}
                aria-pressed={item.id === active}
                disabled={blocked}
                onClick={() => activate(item.id)}
                title={display}
              >
                <BookOpen />
                <span className="cut fill">{display}</span>
                {position && (
                  <span className="muted cut project-position" title={position.label}>
                    {position.label}
                  </span>
                )}
                {item.id === active && <Check />}
              </button>
              {canContinue && (
                <button
                  className="ghost"
                  aria-label={'继续 ' + display + ' · ' + position.label}
                  disabled={blocked}
                  onClick={() => activate(item.id, true)}
                >
                  继续
                </button>
              )}
            </div>
          )
        })}
        {!results.length && (
          <p className="muted" role="status">
            未找到匹配的项目
          </p>
        )}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          create(name)
        }}
      >
        <input
          data-focus={!searchable ? '' : undefined}
          className="field fill"
          aria-label="项目名称"
          maxLength={90}
          placeholder="新项目名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn primary" disabled={blocked || !name.trim()}>
          新建项目
        </button>
      </form>
      {blocked && <p>请先停止当前任务或等待导入完成。</p>}
    </TaskPanel>
  )
}
