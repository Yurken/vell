import { TaskPanel } from '../../shared/ui'
import type { LibraryProps } from './shared'
import type { usePlanDiscovery } from './usePlanDiscovery'
import { PairDialog } from './RecordDialogs'
import { PlanPapers } from '../research/PlanPapers'

type Props = Pick<LibraryProps, 'edit' | 'project' | 'notify'> & { plan: ReturnType<typeof usePlanDiscovery> }

export function DiscoveryResolution({ plan, ...props }: Props) {
  const choice = plan.choice
  const item = choice?.row.item
  return (
    <>
      {choice && item && (
        <TaskPanel title="选择匹配的项目文献" onClose={plan.closeChoice}>
          <div className="lib-title">
            <strong>{item.title}</strong>
            <div className="lib-meta">
              {[item.authors, item.year, item.venue, item.doi].filter(Boolean).join(' · ')}
            </div>
          </div>
          {choice.items.length > 0 ? (
            <PlanPapers papers={choice.items} details open={plan.selectMatch} />
          ) : (
            <span className="muted">同批书目中有多条同名记录。</span>
          )}
          <div className="actions">
            <button className="ghost" onClick={plan.closeChoice}>
              取消
            </button>
            {plan.separate && (
              <button className="btn" onClick={plan.separate}>
                独立保留
              </button>
            )}
          </div>
        </TaskPanel>
      )}
      {plan.pair && (
        <PairDialog
          project={props.project}
          edit={props.edit}
          notify={props.notify}
          {...plan.pair}
          onClose={plan.closePair}
          onPaired={plan.paired}
          onLinked={plan.linked}
        />
      )}
    </>
  )
}
