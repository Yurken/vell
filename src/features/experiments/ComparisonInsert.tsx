import { useState } from 'react'
import { currentDraft, type EditProject, type Project, type Run } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { insertRuns, runParagraph } from './comparisonData'

import { InsertionFields, destination } from './InsertionFields'

export function ComparisonInsert({
  project,
  edit,
  runs,
  close,
  onInserted,
}: {
  project: Project
  edit: EditProject
  runs: Run[]
  close: () => void
  onInserted: () => void
}) {
  const [target, setTarget] = useState(() => destination(currentDraft(project)))
  const [entries, setEntries] = useState(() =>
    runs.map((r) => {
      const text = runParagraph(r)
      return { id: r.id, text, original: text, name: r.name }
    }),
  )
  const [error, setError] = useState(false)
  const draft = project.drafts.find((d) => d.id === target.id)
  function insert() {
    let ok = false
    edit((p) => {
      ok = insertRuns(p, target.id, target.after, target.baseline, entries)
    })
    if (!ok) return setError(true)
    close()
    onInserted()
  }
  return (
    <TaskPanel title="插入实验对比" onClose={close}>
      <InsertionFields project={project} target={target} setTarget={setTarget} />
      {entries.map((item) => (
        <label key={item.id}>
          实验 · {item.name}
          <textarea
            className="field"
            rows={3}
            value={item.text}
            onChange={(e) =>
              setEntries(entries.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)))
            }
          />
        </label>
      ))}
      {error && (
        <p className="red" role="alert">
          实验或目标段落已有变化，请重新预览。
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!draft || entries.some((item) => !item.text.trim())}
          onClick={insert}
        >
          插入 {entries.length} 段
        </button>
      </div>
    </TaskPanel>
  )
}
