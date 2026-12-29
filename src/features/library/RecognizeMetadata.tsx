import { lazy, Suspense, type ComponentProps } from 'react'
import { Dialog } from '../../shared/Dialog'

const Preview = lazy(() => import('./RecognitionDialog').then((m) => ({ default: m.Recognition })))
export function Recognition(props: ComponentProps<typeof Preview>) {
  return (
    <Suspense
      fallback={
        <Dialog title="离线识别书目" onClose={props.close}>
          <span role="status">正在打开文献…</span>
        </Dialog>
      }
    >
      <Preview {...props} />
    </Suspense>
  )
}
