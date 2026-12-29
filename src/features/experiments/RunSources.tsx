import { useState } from 'react'
import type { Project } from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import type { RunInput } from './shared'

type Props = {
  project: Project
  record: RunInput
  run: RunInput
  planning?: boolean
  setRun: (run: RunInput) => void
}
export function RunSources({ project, record, run, planning, setRun }: Props) {
  const notes = project.notes.filter((note) => note.source)
  const [noteId, setNoteId] = useState(record.source ? 'initial' : '')
  function choose(id: string) {
    setNoteId(id)
    setRun({ ...run, source: id === 'initial' ? record.source : notes.find((n) => n.id === id)?.source })
  }

  return (
    <>
      {planning && record.source && <div className="muted">复现提纲 · 第 {record.source.page} 页</div>}
      {!planning && !run.outcome && (notes.length > 0 || record.source) && (
        <label>
          关联摘录
          <select className="field" value={noteId} onChange={(e) => choose(e.target.value)}>
            <option value="">无</option>
            {record.source && <option value="initial">原有出处 · 第 {record.source.page} 页</option>}
            {notes.map((n) => (
              <option key={n.id} value={n.id}>
                {noteTitle(n).slice(0, 56)} · 第 {n.source!.page} 页
              </option>
            ))}
          </select>
        </label>
      )}
      {run.source?.quote && <blockquote className="quote">{run.source.quote}</blockquote>}
      {!!project.codeSnapshots?.length && (
        <label>
          关联代码快照
          <select
            className="field"
            value={run.codeSnapshotId ?? ''}
            onChange={(e) => setRun({ ...run, codeSnapshotId: e.target.value || undefined })}
          >
            <option value="">无</option>
            {project.codeSnapshots.map((snapshot) => (
              <option key={snapshot.id} value={snapshot.id}>
                {snapshot.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}
