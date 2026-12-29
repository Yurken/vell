import { lazy, Suspense, useState } from 'react'
import type { EditProject, Project } from '../../shared/model'
import { suggestSupplement } from '../submission/supplement'
import { rememberRun } from '../workspace/recentRuns'
import { LogDialogs } from './LogDialogs'
import { RecordDialog } from './RunDialogs'
import { saveRecords } from './recordChanges'
import type { RunInput } from './shared'
import type { useLogImport } from './useLogImport'

const ImportDialog = lazy(() => import('./ImportDialog').then((m) => ({ default: m.ImportDialog })))

type Props = {
  project: Project
  edit: EditProject
  logs: ReturnType<typeof useLogImport>
  notify: (text: string) => void
}

export function ExperimentEntry({ project, logs, edit, notify }: Props) {
  // Keep the original task across file reads, table previews and form edits.
  const [taskId] = useState(project.supplement?.id)
  const { record, sheet, setRecord, setSheet } = logs
  function save(records: RunInput[], keepOpen = false) {
    let issue = '当前项目不可用。'
    edit((p) => {
      issue = saveRecords(p, records, record)
      if (issue || records.length !== 1) return
      if (record && 'id' in record) {
        if (typeof record.id === 'string') rememberRun(p, record.id)
        return
      }
      const id = p.runs[0].id
      rememberRun(p, id)
      suggestSupplement(p, taskId, id)
    })
    if (issue) return issue
    notify(sheet ? '已导入 ' + records.length + ' 条实验记录' : '已保存实验记录')
    setRecord(undefined)
    if (!keepOpen) setSheet(undefined)
    return ''
  }
  return (
    <>
      {record && (
        <RecordDialog
          project={project}
          record={record}
          onSave={(v) => save([v])}
          onClose={() => setRecord(undefined)}
        />
      )}
      <LogDialogs logs={logs} />
      {sheet && (
        <Suspense fallback={null}>
          <ImportDialog runs={project.runs} sheet={sheet} onSave={save} onClose={() => setSheet(undefined)} />
        </Suspense>
      )}
    </>
  )
}
