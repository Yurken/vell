import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Draft, Project, Source } from '../../shared/model'
import { TaskPanel } from '../../shared/Dialog'
const ReferenceDialog = lazy(() => import('./ReferenceDialog'))

export type DraftReferenceProps = {
  project: Project
  draft: Draft
  source: Pick<Source, 'paperId' | 'page'>
  label?: string
  onSaved?: () => void
  editLibrary?: () => void
}

export function EditDraftReference(props: DraftReferenceProps) {
  const { project, draft, source, label = '补全书目' } = props
  const [open, show] = useState(false)
  const close = () => show(false)
  if (!source.paperId || source.paperId.startsWith('web:') || !project.drafts.includes(draft)) return null
  return (
    <>
      <button type="button" className="btn" onClick={() => show(true)}>
        {label}
      </button>
      {open &&
        createPortal(
          <Suspense
            fallback={
              <TaskPanel title="本稿书目" onClose={close}>
                <span role="status">正在读取书目…</span>
              </TaskPanel>
            }
          >
            <ReferenceDialog {...props} close={close} />
          </Suspense>,
          document.body,
        )}
    </>
  )
}
