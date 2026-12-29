import { lazy, Suspense, type ComponentProps } from 'react'

const Details = lazy(() => import('./MetricDetails'))

export function MetricSource(props: ComponentProps<typeof Details>) {
  return (
    <Suspense fallback={null}>
      <Details {...props} />
    </Suspense>
  )
}
