import { lazy, Suspense, useState } from 'react'
import type { EditProject, Project, Run, Submission } from '../../shared/model'
import { recordForRun } from './reviewEvidence'
import { reviewTarget } from './reviewSelection'
import type { ConditionSelection } from './conditionReply'
import type { Comment } from './shared'

const ConditionDialog = lazy(() => import('./ConditionDialog').then((m) => ({ default: m.ConditionDialog })))

type Props = {
  project: Project
  entry: Submission
  comment: Comment
  edit: EditProject
  run: Run
  activate: () => void
}
export function ConditionAccess({ project, entry, comment, edit, run, activate }: Props) {
  const [selection, set] = useState<ConditionSelection>()
  const close = () => set(undefined)
  const record = recordForRun(project, run, comment)
  function open() {
    activate()
    set({ target: reviewTarget(project, entry, comment), run: record })
  }
  return (
    <>
      {!!record.conditions?.length && (
        <button className="btn" onClick={open}>
          引用条件
        </button>
      )}
      {selection && (
        <Suspense fallback={null}>
          <ConditionDialog selection={selection} comment={comment} edit={edit} cancel={close} done={close} />
        </Suspense>
      )}
    </>
  )
}
