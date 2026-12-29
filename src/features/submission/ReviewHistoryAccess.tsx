import { lazy, Suspense, useState } from 'react'
import type { EditProject, Project, Submission } from '../../shared/model'
import { reviewHistory } from './reviewHistory'

const ReviewHistory = lazy(() => import('./ReviewHistoryDialog'))
type Props = {
  project: Project
  submission: Submission
  edit: EditProject
  originalId?: string
  locked: boolean
}

export function ReviewHistoryAccess({ project, submission, edit, originalId, locked }: Props) {
  const [open, show] = useState(false)
  const history = reviewHistory(project, submission)
  if (!history?.length) return null
  return (
    <>
      <button className="ghost" onClick={() => show(true)} title={originalId ? '回查原意见' : undefined}>
        历史审稿
      </button>
      {open && (
        <Suspense fallback={null}>
          <ReviewHistory
            rounds={history}
            submission={submission}
            edit={edit}
            originalId={originalId}
            locked={locked}
            close={() => show(false)}
          />
        </Suspense>
      )}
    </>
  )
}
