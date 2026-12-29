import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import { projectNames } from '../workspace/projectNames'
import { currentDraft, type Project } from '../../shared/model'
import { resumeCheck } from '../workspace/checkTrail'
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
  const [selected, select] = useState(checks.resume?.draftId ?? project.draftId)
  const draft = project.drafts.find((d) => d.id === selected) ?? currentDraft(project)
  const labels = projectNames(project.drafts.map((d) => ({ id: d.id, name: d.title || '未命名文稿' })))
  const items = reviewIssues(project, draft)
  const current = resumeCheck(items, checks.resume)
  return (
    <Dialog title="文稿校验" onClose={close}>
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
      <div className="scroller results">
        {items.map((item, i) => (
          <CheckItem
            key={i}
            item={item}
            current={current}
            open={() => {
              close()
              checks.inspect(item, items)
            }}
          />
        ))}
        {!items.length && <p role="status">暂无待核对项。</p>}
      </div>
    </Dialog>
  )
}
