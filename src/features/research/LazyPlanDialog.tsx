import { lazy, Suspense, type ComponentProps } from 'react'
import { Dialog } from '../../shared/ui'

const Editor = lazy(() => import('./PlanDialog').then((m) => ({ default: m.PlanDialog })))

export function PlanDialog(props: ComponentProps<typeof Editor>) {
  return (
    <Suspense
      fallback={
        <Dialog title="研究计划" onClose={props.onClose}>
          <span role="status">正在打开计划…</span>
        </Dialog>
      }
    >
      <Editor {...props} />
    </Suspense>
  )
}
