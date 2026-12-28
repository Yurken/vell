import type { Draft, Project } from '../../shared/model'

export function destination(draft: Draft) {
  const block =
    draft.blocks.find((b) => b.id === draft.cursor?.blockId) ?? draft.blocks[draft.blocks.length - 1]
  return { id: draft.id, after: block.id, baseline: block.text }
}
export type Destination = ReturnType<typeof destination>

export function InsertionFields({
  project,
  target,
  setTarget,
}: {
  project: Project
  target: Destination
  setTarget: (target: Destination) => void
}) {
  const draft = project.drafts.find((d) => d.id === target.id)
  return (
    <>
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
    </>
  )
}
