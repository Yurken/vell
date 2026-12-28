import { lazy, Suspense, type ComponentProps } from 'react'

const History = lazy(() => import('./VersionDialog').then((m) => ({ default: m.VersionDialog })))

export function DraftVersions(props: ComponentProps<typeof History>) {
  return (
    <Suspense fallback={null}>
      <History {...props} />
    </Suspense>
  )
}
