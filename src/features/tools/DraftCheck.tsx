import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import { projectNames } from '../workspace/projectNames'
import { currentDraft, type Project } from '../../shared/model'
import { checkKey } from '../workspace/checkTrail'
import { useCheckResults } from '../workspace/useCheckResults'
import type { CheckControls } from '../workspace/useCheckTrail'
import { CheckItem } from '../writing/CheckItem'
import { reviewIssues } from '../writing/reviewFindings'

export function DraftCheck({
  project,
  checks,
  close,
}: {
  project: Project
  checks: CheckControls
  close: () => void
}) {
  const resume = checks.resume?.projectId === project.id && !checks.resume.review ? checks.resume : undefined
  const [selected, select] = useState(resume?.draftId ?? project.draftId)
  const draft = project.drafts.find((d) => d.id === selected) ?? currentDraft(project)
  const labels = projectNames(project.drafts.map((d) => ({ id: d.id, name: d.title || '未命名文稿' })))
  const items = reviewIssues(project, draft)
  const { root, rowProps } = useCheckResults(project, draft, items, resume)
  return (
    <TaskPanel placement="wide" title="文稿校验" onClose={close}>
      <select
        aria-label="选择文稿"
        className="field"
        value={draft.id}
        onChange={(e) => select(e.target.value)}
      >
        {project.drafts.map((d) => (
          <option key={d.id} value={d.id}>
            {labels.get(d.id)}
          </option>
        ))}
      </select>
      <div ref={root} tabIndex={-1} className="scroller results">
        {items.map((item) => (
          <CheckItem
            key={checkKey(item)}
            {...rowProps(item)}
            open={() => {
              close()
              checks.inspect(item, items)
            }}
          />
        ))}
        {!items.length && <p role="status">暂无待核对项。</p>}
      </div>
    </TaskPanel>
  )
}
