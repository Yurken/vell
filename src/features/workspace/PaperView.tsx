import { lazy, Suspense, type ComponentProps } from 'react'

const Content = lazy(() => import('./PaperContent').then(({ PaperContent }) => ({ default: PaperContent })))

export function PaperView(props: ComponentProps<typeof Content>) {
  return (
    <Suspense
      fallback={
        <div className="empty" role="status">
          正在打开文献…
        </div>
      }
    >
      <Content {...props} />
    </Suspense>
  )
}
