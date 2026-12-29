import { useState } from 'react'
import type { EditProject, Project, StudyRecord } from '../../shared/model'
import { existingStudyRun, saveStudyRun, studyRunDraft } from './studyRun'
import { RecordDialog } from './RunDialogs'
import type { RunInput } from './shared'

interface Props {
  project: Project
  edit: EditProject
  record: StudyRecord
  page?: number
  open: (id: string) => void
}

export function StudyExperiment({ project, edit, record, page, open }: Props) {
  const [input, start] = useState<RunInput>()
  const run = existingStudyRun(project, record, page)
  function save(draft: RunInput) {
    if (!page) return '请选择对应页。'
    let error: string | undefined = '项目已切换，请重新打开记录。'
    edit((p) => {
      error = saveStudyRun(p, record, page, draft)
    })
    if (error) return error
    start(undefined)
  }
  return (
    <>
      <button
        className="btn"
        disabled={!page}
        onClick={() => {
          if (run) open(run.id)
          else start(studyRunDraft(project, record, page))
        }}
      >
        {run ? '查看实验' : '筹备实验'}
      </button>
      {input && (
        <RecordDialog
          planning
          project={project}
          record={input}
          onSave={save}
          onClose={() => start(undefined)}
        />
      )}
    </>
  )
}
