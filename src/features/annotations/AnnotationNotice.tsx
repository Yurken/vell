import { lazy, Suspense, useState } from 'react'
import type { Block, EditProject, Note, Project } from '../../shared/model'
import { displayTrace } from './traceIndex'
import { reviewTarget, statusText, type Revision } from './revision'

const RevisionDialog = lazy(() => import('./RevisionDialog'))

type Props = {
  record: Note | Block
  project: Project
  edit: EditProject
}

export function AnnotationNotice({ project, record, edit }: Props) {
  const [review, show] = useState<Revision>()
  const trace = displayTrace(project.papers, record)
  if (review)
    return (
      <Suspense fallback={null}>
        <RevisionDialog review={review} edit={edit} close={() => show(undefined)} />
      </Suspense>
    )
  if (!trace || trace.status === 'same') return null
  if (trace.status !== 'changed') return <span className="muted">{statusText[trace.status]}</span>
  const destination =
    'modified' in record ? { noteId: record.id } : { draftId: project.draftId, blockId: record.id }
  return (
    <button type="button" className="link" onClick={() => show(reviewTarget(project, destination))}>
      {statusText[trace.status]}
    </button>
  )
}
