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
  const items = reviewIssues(project, currentDraft(project))
  const current = resumeCheck(items, checks.resume)
  return (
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
  )
}
