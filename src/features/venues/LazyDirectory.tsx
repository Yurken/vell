import { lazy, Suspense } from 'react'
import type { DirectoryProps } from './useVenueDirectory'

const Directory = lazy(() => import('./VenueDirectory').then((m) => ({ default: m.VenueDirectory })))

export function VenueDirectory(props: DirectoryProps) {
  return (
    <Suspense fallback={null}>
      <Directory {...props} />
    </Suspense>
  )
}
