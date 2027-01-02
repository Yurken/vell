import { lazy, Suspense, type ComponentProps } from 'react'
import { TaskPanel } from '../../shared/ui'

const Editor = lazy(() => import('./PlanDialog').then((m) => ({ default: m.PlanDialog })))

export function PlanDialog(props: ComponentProps<typeof Editor>) {
  return (
    <Suspense
      fallback={
        <TaskPanel title="研究计划" onClose={props.onClose}>
          <span role="status">正在打开计划…</span>
        </TaskPanel>
      }
    >
      <Editor {...props} />
    </Suspense>
  )
}
