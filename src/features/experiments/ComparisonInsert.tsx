import { useState } from 'react'
import { currentDraft, type Draft, type EditProject, type Project, type Run } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { insertRuns, runParagraph } from './comparisonData'

function destination(draft: Draft) {
  const block =
    draft.blocks.find((b) => b.id === draft.cursor?.blockId) ?? draft.blocks[draft.blocks.length - 1]
  return { id: draft.id, after: block.id, baseline: block.text }
}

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
    <Dialog title="插入实验对比" onClose={close}>
      <label>
        目标文稿
        <select
          className="field"
          value={target.id}
          onChange={(e) => {
            const draft = project.drafts.find((d) => d.id === e.target.value)
            if (draft) setTarget(destination(draft))
          }}
        >
          {project.drafts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title || '未命名文稿'}
            </option>
          ))}
        </select>
      </label>
      <label>
        插入位置
        <select
          className="field"
          value={target.after}
          onChange={(e) => {
            const block = draft?.blocks.find((b) => b.id === e.target.value)
            if (block) setTarget({ ...target, after: block.id, baseline: block.text })
          }}
        >
          {draft?.blocks.map((b, i) => (
            <option key={b.id} value={b.id}>
              第 {i + 1} 段后 · {b.text.slice(0, 36) || '空白段落'}
            </option>
          ))}
        </select>
      </label>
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
    </Dialog>
  )
}
