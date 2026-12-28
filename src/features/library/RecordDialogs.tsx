import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import { importOne } from '../workspace/usePapers'
import { accessLabel, pairPdf, screen, statusOf, statusLabels, type Entry } from './records'
import type { LibraryProps } from './shared'
import type { Candidate } from './types'

type Controls = Pick<LibraryProps, 'project' | 'edit' | 'notify'> & { onClose: () => void }

export function ScreeningDialog({ entry, onClose, edit }: Controls & { entry: Entry }) {
  const [status, setStatus] = useState(statusOf(entry))
  const [reason, setReason] = useState(entry.screening?.reason ?? '')
  const required = status === 'excluded'
  return (
    <Dialog title="筛选文献" onClose={onClose}>
      <strong className="lib-title">{entry.title}</strong>
      <div className="lib-meta">
        {[accessLabel(entry), entry.authors, entry.venue, entry.year, entry.doi].filter(Boolean).join(' · ')}
      </div>
      {entry.abstract && <p className="lib-abstract">{entry.abstract}</p>}
      {!!entry.screeningHistory?.length && (
        <details className="lib-excerpts">
          <summary>筛选记录 · {entry.screeningHistory.length}</summary>
          {entry.screeningHistory.map((old, i) => (
            <div className="lib-meta" key={i}>
              {statusLabels[old.status]}
              {old.reason && ' · ' + old.reason}
            </div>
          ))}
        </details>
      )}
      <div className="segments">
        {(['pending', 'included', 'excluded'] as const).map((k) => (
          <button
            key={k}
            aria-pressed={status === k}
            onClick={() => {
              if (k !== status) setReason(k === entry.screening?.status ? entry.screening.reason : '')
              setStatus(k)
            }}
          >
            {k === 'pending' ? '待筛选' : k === 'included' ? '纳入' : '排除'}
          </button>
        ))}
      </div>
      {status !== 'pending' && (
        <label>
          {required ? '排除理由' : '纳入理由（可选）'}
          <textarea
            className="field"
            rows={3}
            required={required}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={required && !reason.trim()}
          onClick={() => {
            edit((p) => {
              screen(p, entry.id, status === 'pending' ? undefined : { status, reason: reason.trim() })
            })
            onClose()
          }}
        >
          保存筛选
        </button>
      </div>
    </Dialog>
  )
}

function useAttach({ edit, notify, onClose, entry, project }: Controls & { entry: Candidate }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function attach(file: File | undefined, id: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const paper =
        project.papers.find((p) => p.id === id) ??
        project.removedPapers?.find((row) => row.paper.id === id)?.paper
      const target = paper
        ? { id: paper.id, name: paper.fileName, size: paper.size }
        : file
          ? await importOne(file)
          : undefined
      if (!target) throw new Error('请选择全文。')
      let problem = ''
      edit((p) => {
        problem = pairPdf(p, entry.id, target)
      })
      if (problem) throw new Error(problem)
      notify(
        project.removedPapers?.some((row) => row.paper.id === target.id) ? '已恢复并关联全文' : '已关联全文',
      )
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return { attach, error, busy }
}

export function PairDialog(props: Controls & { entry: Candidate }) {
  const { entry, project, onClose } = props
  const [file, setFile] = useState<File>()
  const [id, setId] = useState('')
  const restoring = !!project.removedPapers?.some((row) => row.paper.id === id)
  const { attach, error, busy } = useAttach(props)
  return (
    <Dialog
      title="补充全文"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <strong className="lib-title">{entry.title}</strong>
      {entry.doi && <span className="muted">{entry.doi}</span>}
      {!!(project.papers.length || project.removedPapers?.length) && (
        <label>
          项目内 PDF
          <select
            className="field"
            value={id}
            disabled={busy}
            onChange={(e) => {
              setId(e.target.value)
              setFile(undefined)
            }}
          >
            <option value="">选择本地文件</option>
            {project.papers.map((p) => (
              <option value={p.id} key={p.id}>
                {p.title}
              </option>
            ))}
            {!!project.removedPapers?.length && (
              <optgroup label="已移除文献">
                {project.removedPapers.map(({ paper }) => (
                  <option key={paper.id} value={paper.id}>
                    {paper.title} · 已移除
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      )}
      {!id && (
        <input
          className="field"
          type="file"
          accept=".pdf,application/pdf"
          aria-label="本地 PDF"
          disabled={busy}
          onChange={(e) => setFile(e.target.files?.[0])}
        />
      )}
      {id && <span className="muted">仅补充缺失的书目信息，保留已编辑的字段和摘录。</span>}
      {error && (
        <div className="red" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={busy || (!file && !id)}
          onClick={() => void attach(file, id)}
        >
          {busy ? '正在导入…' : restoring ? '恢复并关联' : '确认关联'}
        </button>
      </div>
    </Dialog>
  )
}
