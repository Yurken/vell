import { dragRegion } from './useWindowChrome'
import { lazy, Suspense, useState } from 'react'
import { download } from '../../shared/files'
import type { Workspace } from '../../shared/model'
import { workspaceStore as store } from './useWorkspace'

const ConflictDialog = lazy(() => import('./ConflictDialog'))
export function SaveAlert({ error, conflict, data }: { error: string; conflict: boolean; data: Workspace }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div role="alert" className="save-alert" {...dragRegion}>
        {error}
        <button
          className="btn"
          onClick={() =>
            download(
              'Vell-工作区草稿.json',
              JSON.stringify({ schema: 1, active: data.active, projects: data.projects }),
              'application/json',
            )
          }
        >
          导出草稿
        </button>
        {conflict ? (
          <button className="btn" onClick={() => setOpen(true)}>
            处理冲突
          </button>
        ) : (
          <button className="btn" onClick={store.flush}>
            重试
          </button>
        )}
      </div>
      {open && conflict && (
        <Suspense fallback={null}>
          <ConflictDialog onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
