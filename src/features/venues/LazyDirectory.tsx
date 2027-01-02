import { lazy, Suspense } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { DirectoryProps } from './useVenueDirectory'

const Directory = lazy(() => import('./VenueDirectory').then((m) => ({ default: m.VenueDirectory })))

export function VenueDirectory(props: DirectoryProps) {
  return (
    <Suspense
      fallback={
        <TaskPanel placement="wide" title="刊会目录" onClose={props.onClose}>
          <span role="status">正在打开目录…</span>
        </TaskPanel>
      }
    >
      <Directory {...props} />
    </Suspense>
  )
}
