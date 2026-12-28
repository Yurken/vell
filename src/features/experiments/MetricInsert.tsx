import { useState } from 'react'
import { currentDraft, type Project, type EditProject } from '../../shared/model'
import { destination, InsertionFields } from './InsertionFields'
import { insertReport, paragraph } from './metricReport'
import type { Group, SummaryOptions } from './metricSummary'

type Props = {
  project: Project
  edit: EditProject
  groups: Group[]
  options: SummaryOptions
  back: () => void
  done: () => void
}

export function MetricInsert({ project, edit, groups, options, back, done }: Props) {
  const [target, setTarget] = useState(() => destination(currentDraft(project)))
  const [error, setError] = useState(false)
  const [entries, setEntries] = useState(() =>
    groups.flatMap((group) => {
      const text = paragraph(group, options)
      return text ? [{ text, rows: group.rows.map((row) => row.run), name: group.name }] : []
    }),
  )
  function insert() {
    let ok = false
    edit((project) => {
      ok = insertReport(project, target, entries)
    })
    if (!ok) return setError(true)
    done()
  }
  return (
    <>
      <div className="exp-fields">
        <InsertionFields project={project} target={target} setTarget={setTarget} />
      </div>
      {entries.length < groups.length && (
        <div className="muted">{groups.length - entries.length} 组没有有效观测，未生成段落。</div>
      )}
      {entries.map((entry, index) => (
        <label key={entry.name}>
          {entry.name} · {entry.rows.length} 条来源
          <textarea
            className="field"
            rows={4}
            value={entry.text}
            aria-label={'汇总段落 ' + (index + 1)}
            onChange={(e) =>
              setEntries(entries.map((item, i) => (i === index ? { ...item, text: e.target.value } : item)))
            }
          />
        </label>
      ))}
      {error && (
        <div className="red" role="alert">
          实验或目标段落已变化，请返回重新预览。
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={back}>
          返回汇总
        </button>
        <button
          className="btn primary"
          disabled={!entries.length || entries.some((item) => !item.text.trim())}
          onClick={insert}
        >
          插入 {entries.length} 段
        </button>
      </div>
    </>
  )
}
