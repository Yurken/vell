import { lazy, Suspense } from 'react'
import { Dialog } from '../../shared/ui'
import type { DirectoryProps } from './useVenueDirectory'

const Directory = lazy(() => import('./VenueDirectory').then((m) => ({ default: m.VenueDirectory })))

export function VenueDirectory(props: DirectoryProps) {
  return (
    <Suspense
      fallback={
        <Dialog title="刊会目录" onClose={props.onClose}>
          <span role="status">正在打开目录…</span>
        </Dialog>
      }
    >
      <Directory {...props} />
    </Suspense>
  )
}
