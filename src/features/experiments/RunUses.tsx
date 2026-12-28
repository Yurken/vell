import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import type { Project, Run } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { runUses, type RunUse } from './runReferences'

function PreviousResult({ saved, run }: { saved: NonNullable<RunUse['saved']>; run: Run }) {
  const previous = saved.run
  if (!previous) return <span className="muted">{saved.when}未保存实验结果</span>
  if (previous.name === run.name && previous.result === run.result) return null
  const renamed = previous.name !== run.name
  const changed = previous.result !== run.result
  const caption = renamed && changed ? '名称和结果' : renamed ? '名称' : '结果'
  function value(item: Pick<Run, 'name' | 'result'>) {
    return [renamed && item.name, changed && (item.result || '未记录')].filter(Boolean).join(' · ')
  }
  return (
    <details className="exp-prior">
      <summary>
        {saved.when}的{caption}与当前不同
      </summary>
      <div>
        {saved.when} · {value(previous)}
      </div>
      <div>当前 · {value(run)}</div>
    </details>
  )
}

type Props = {
  project: Project
  run: Run
  pick: (hit: Hit) => void
  close: () => void
}

export function RunUses({ project, run, pick, close }: Props) {
  const [limit, setLimit] = useState(12)
  const rows = runUses(project, run.id)
  if (!rows.length) return null
  return (
    <section aria-label="使用位置" className="exp-uses">
      <strong>使用位置 · {rows.length}</strong>
      <div className="scroller">
        {rows.slice(0, limit).map(({ key, hit, context, saved }) => (
          <div key={key} className="exp-use">
            <button
              className="list-row"
              onClick={() => {
                close()
                pick(hit)
              }}
            >
              <span className="fill">
                <span>{hit.category}</span>
                {context && <span className="muted"> · {context}</span>}
                <span className="muted cut" title={hit.title}>
                  {hit.title || '空段落'}
                </span>
              </span>
              <ArrowUpRight size={15} aria-hidden />
            </button>
            {saved && <PreviousResult saved={saved} run={run} />}
          </div>
        ))}
        {rows.length > limit && (
          <button className="ghost" onClick={() => setLimit(limit + 12)}>
            显示更多
          </button>
        )}
      </div>
    </section>
  )
}
