import { FileButton } from '../../shared/FileButton'
import { useState } from 'react'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import { accessLabel, screen, statusOf, statusLabels, type Entry } from './records'
import type { LibraryProps } from './shared'
import { useAttach, type PairProps } from './useAttach'
import type { PdfRef } from './planPair'

type Controls = Pick<LibraryProps, 'project' | 'edit' | 'notify'> & { onClose: () => void }

export function ScreeningDialog({ entry, onClose, edit }: Controls & { entry: Entry }) {
  const [status, setStatus] = useState(statusOf(entry))
  const [reason, setReason] = useState(entry.screening?.reason ?? '')
  const required = status === 'excluded'
  return (
    <TaskPanel placement="top" draft={{ status, reason }} title="筛选文献" onClose={onClose}>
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
        <CancelEdit />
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
    </TaskPanel>
  )
}

export function PairDialog(props: PairProps) {
  const { entry, onClose, onPaired } = props
  const { busy, error, choices, selected, file, choose, attach, selectFile } = useAttach(props)
  const current = choices.filter((f) => !f.removed)
  const removed = choices.filter((f) => f.removed)
  const counts = new Map<string, number>()
  for (const f of choices) counts.set(f.title, (counts.get(f.title) ?? 0) + 1)
  function option(f: PdfRef) {
    const label =
      (counts.get(f.title) ?? 0) > 1
        ? [f.title, f.year, f.doi, f.name, f.id.slice(0, 8)].filter(Boolean).join(' · ')
        : f.title
    return (
      <option key={f.id} value={f.id}>
        {label}
        {f.removed ? ' · 已移除' : ''}
      </option>
    )
  }
  return (
    <TaskPanel
      title="补充全文"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <strong className="lib-title">{entry.title}</strong>
      {(entry.doi || entry.authors || entry.year) && (
        <span className="muted">{[entry.authors, entry.year, entry.doi].filter(Boolean).join(' · ')}</span>
      )}
      {!!choices.length && (
        <label>
          项目内 PDF
          <select
            className="field"
            value={selected?.id ?? ''}
            disabled={busy}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">选择本地文件</option>
            {current.map(option)}
            {!!removed.length && <optgroup label="已移除文献">{removed.map(option)}</optgroup>}
          </select>
        </label>
      )}
      {!selected && (
        <div className="row">
          <FileButton label="本地 PDF" accept=".pdf,application/pdf" disabled={busy} select={selectFile}>
            选择本地 PDF
          </FileButton>
          {file && (
            <span className="fill cut" title={file.name}>
              {file.name}
            </span>
          )}
        </div>
      )}
      {selected && (
        <div className="stack">
          <span className="lib-title">
            {[selected.title, selected.doi, selected.name].filter(Boolean).join(' · ')}
          </span>
          <span className="hint">仅补充缺失的书目信息，保留已编辑的字段和摘录。</span>
        </div>
      )}
      {error && (
        <div className="red" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={busy || (!file && !selected)} onClick={() => void attach()}>
          {busy
            ? '正在导入…'
            : selected?.removed
              ? onPaired
                ? '恢复关联并打开'
                : '恢复并关联'
              : onPaired
                ? '关联并打开'
                : '确认关联'}
        </button>
      </div>
    </TaskPanel>
  )
}
