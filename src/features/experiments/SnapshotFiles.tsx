import { useMemo, useState } from 'react'
import type { CodeFile, CodeSnapshot } from '../../shared/model'
import { compareFiles, isLog } from './snapshotData'
import { compareLines } from './snapshotDiff'
import './snapshots.css'

type Props = {
  snapshot: CodeSnapshot
  baseline?: CodeSnapshot
  importLog?: (file: CodeFile) => void
  remove?: (path: string) => void
}

function Diff({ before, after }: { before: string; after: string }) {
  const changes = useMemo(() => compareLines(before, after), [before, after])
  return (
    <pre className="exp-code-text" aria-label="文件差异">
      {changes.map((chunk, i) => (
        <span key={i} className={chunk.kind === 'remove' ? 'red' : chunk.kind === 'add' ? 'good' : ''}>
          {chunk.text}
        </span>
      ))}
    </pre>
  )
}

export function SnapshotFiles({ snapshot, baseline, importLog, remove }: Props) {
  const [path, setPath] = useState('')
  const entries = compareFiles(snapshot, baseline)
  const current =
    entries.find((entry) => entry.path === path) ??
    entries.find((entry) => entry.status !== '相同') ??
    entries[0]
  if (!current) return null
  const { file, before } = current
  return (
    <div className="exp-code-files">
      <div className="exp-code-paths" role="group" aria-label="快照文件">
        {entries.map((entry) => (
          <button
            key={entry.path}
            title={entry.path}
            aria-pressed={entry === current}
            onClick={() => setPath(entry.path)}
          >
            <span className="cut fill">{entry.path}</span>
            {entry.status && <small className="muted">{entry.status}</small>}
          </button>
        ))}
      </div>
      <div className="exp-code-panel">
        <div className="row">
          <span className="fill cut" title={current.path}>
            {current.path}
          </span>
          {file && isLog(file.path) && importLog && (
            <button className="link" onClick={() => importLog(file)}>
              导入此日志
            </button>
          )}
          {remove && snapshot.files.length > 1 && (
            <button className="link" onClick={() => remove(current.path)}>
              移出快照
            </button>
          )}
        </div>
        {baseline && current.status !== '相同' ? (
          <Diff before={before?.text ?? ''} after={file?.text ?? ''} />
        ) : (
          <pre className="exp-code-text" aria-label="文件内容">
            {file?.text || '空文件'}
          </pre>
        )}
        <div className="quiet cut" title={file?.sha256 ?? before?.sha256}>
          {current.status === '删除' && '原文件 · '}SHA-256 {(file ?? before)?.sha256}
        </div>
      </div>
    </div>
  )
}
