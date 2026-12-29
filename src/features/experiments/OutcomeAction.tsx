import { useState } from 'react'
import type { Project, EditProject, Run } from '../../shared/model'
import { pendingSupplementRun } from '../submission/supplementTrack'
import { RecordDialog } from './RunDialogs'
import { outcomeDraft, saveOutcome } from './outcome'
import type { RunInput } from './shared'

type Props = {
  project: Project
  edit: EditProject
  run: Run
  open: (id: string) => void
  supplement?: boolean
}
export function OutcomeAction({ project, edit, run, open, supplement }: Props) {
  const [pending, start] = useState<{ base: Run; record: RunInput; taskId?: string }>()
  function begin() {
    const record = outcomeDraft(project, run)
    if (!record) return
    const taskId = supplement || pendingSupplementRun(project, run.id) ? project.supplement?.id : undefined
    start({ base: run, record, taskId })
  }
  function save(draft: RunInput) {
    if (!pending) return
    let result: ReturnType<typeof saveOutcome> | undefined
    edit((p) => {
      result = saveOutcome(p, pending.base, draft, pending.taskId)
    })
    if (!result?.id) return result?.error ?? '项目已切换，请重新打开。'
    start(undefined)
    open(result.id)
  }
  return (
    <>
      <button className="btn primary" type="button" onClick={begin}>
        登记结果
      </button>
      {pending && (
        <RecordDialog
          project={project}
          record={pending.record}
          plan={pending.base}
          onClose={() => start(undefined)}
          onSave={save}
        />
      )}
    </>
  )
}
