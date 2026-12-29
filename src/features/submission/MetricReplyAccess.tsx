import { lazy, Suspense, useState } from 'react'
import type { EditProject, Project, Submission, Source } from '../../shared/model'
import type { Comment } from './shared'
import type { MetricSelection } from './metricReviewProposal'
import { reviewTarget, type ReviewTarget } from './reviewSelection'

const MetricReplyDialog = lazy(() => import('./MetricReplyDialog'))
const Archive = lazy(() => import('./ArchivedMetric'))

type Props = {
  project: Project
  entry: Submission
  comment: Comment
  blockId: string
  edit: EditProject
  openSource: (source: Source) => void
  target?: ReviewTarget
  activate?: () => void
  done?: () => void
}

export function MetricReplyAccess({
  project,
  entry,
  comment,
  blockId,
  edit,
  openSource,
  target,
  activate,
  done,
}: Props) {
  const [selection, set] = useState<MetricSelection>()
  const close = () => set(undefined)
  const finish = () => {
    close()
    done?.()
  }
  return (
    <>
      <button
        className="btn"
        onClick={() => {
          activate?.()
          set({ blockId, target: target ?? reviewTarget(project, entry, comment) })
        }}
      >
        引用汇总
      </button>
      {selection && (
        <Suspense fallback={null}>
          <MetricReplyDialog
            project={project}
            selection={selection}
            edit={edit}
            cancel={close}
            done={finish}
            openSource={(source) => {
              finish()
              openSource(source)
            }}
          />
        </Suspense>
      )}
    </>
  )
}

export function ArchivedMetric({ comment }: { comment: Comment }) {
  const report = comment.reviewed?.metricSummary
  if (!report) return null
  return (
    <Suspense fallback={null}>
      <Archive report={report} />
    </Suspense>
  )
}
