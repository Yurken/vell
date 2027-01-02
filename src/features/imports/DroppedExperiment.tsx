import { useState } from 'react'
import type { Project, EditProject } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { RecordDialog } from '../experiments/RunDialogs'
import { ImportDialog } from '../experiments/ImportDialog'
import { useLogImport } from '../experiments/useLogImport'
import { saveRecords } from '../experiments/recordChanges'
import type { RunInput } from '../experiments/shared'
import { useInitialFile } from './useInitialFile'

type Props = {
  file: File
  project: Project
  edit: EditProject
  close: (changed?: boolean) => void
  notify: (s: string) => void
}
export function DroppedExperiment({ file, project, edit, close, notify }: Props) {
  const { openLog, record, sheet, problem, retryRead } = useLogImport()
  const [applied, mark] = useState(false)
  useInitialFile(file, openLog)
  function save(rows: RunInput[], pending = false) {
    let error = '当前项目不可用。'
    edit((p) => {
      error = saveRecords(p, rows)
    })
    if (error) return error
    mark(true)
    notify('已导入 ' + rows.length + ' 条实验记录')
    if (!pending) close(true)
    return ''
  }
  const cancel = () => close(applied)
  if (record)
    return <RecordDialog project={project} record={record} onClose={cancel} onSave={(row) => save([row])} />
  if (sheet) return <ImportDialog runs={project.runs} sheet={sheet} onClose={cancel} onSave={save} />
  return (
    <TaskPanel title="导入实验记录" onClose={cancel}>
      {problem ? (
        <>
          <span role="alert">{problem.message}</span>
          <div className="actions">
            <button className="btn" onClick={cancel}>
              取消
            </button>
            <button className="btn primary" onClick={retryRead}>
              重试读取
            </button>
          </div>
        </>
      ) : (
        <span className="muted">正在读取…</span>
      )}
    </TaskPanel>
  )
}
