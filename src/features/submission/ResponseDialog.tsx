import type { Project, Submission } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { responseText } from './reviewState'
import { useResponseExport, type LetterOptions } from './useResponseExport'

export function ResponseDialog({
  project,
  entry,
  initial = { format: 'md', paragraphs: false },
  inspect,
  onClose,
}: {
  project: Project
  entry: Submission
  initial?: LetterOptions
  inspect: (id: string, options: LetterOptions, key: string) => void
  onClose: () => void
}) {
  const flow = useResponseExport(project, entry, initial)
  const { preview, options, changed, busy, error, disabled } = flow
  const { content, ready, pending, locked, missing } = preview
  const text = responseText(content, options.format === 'md')
  return (
    <TaskPanel
      title="审稿回复"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <div className="row wrap">
        <span className="muted fill">
          已处理 {ready} / {entry.comments.length} 条
        </span>
        <label className="row">
          <input
            type="checkbox"
            disabled={busy || changed}
            checked={options.paragraphs}
            onChange={(e) => flow.include(e.target.checked)}
          />
          附上关联段落
        </label>
      </div>
      {options.paragraphs && (
        <span className="hint">
          {locked ? '段落取自本轮归档记录。' : '段落取自当前文稿。'}
          {missing.length > 0 && <strong>意见 {missing.join('、')} 缺少关联段落，未附入。</strong>}
        </span>
      )}
      <textarea
        className="field"
        aria-label="回复信预览"
        readOnly
        rows={pending.length ? 10 : 15}
        value={text}
        placeholder="标记已处理后，回复将按原编号排入此处。"
      />
      {pending.length > 0 && (
        <div className="scroller results" aria-label="待核对意见">
          {pending.map((item) => (
            <button
              key={item.id}
              className="list-row"
              aria-label={'查看意见 ' + item.number}
              disabled={busy || changed}
              onClick={() => inspect(item.id, options, preview.key)}
            >
              <span>意见 {item.number}</span>
              <span className="cut fill">{item.text}</span>
              <span className="muted">{locked ? '只读' : item.reason}</span>
            </button>
          ))}
        </div>
      )}
      {pending.length > 0 && !!ready && (
        <label className="row">
          <input
            type="checkbox"
            checked={!changed && flow.partial}
            disabled={busy || changed}
            onChange={(e) => flow.allow(e.target.checked)}
          />
          跳过 {pending.length} 条待回复意见，只导出已处理的部分
        </label>
      )}
      {changed && (
        <div className="row wrap" role="alert">
          <span className="fill">意见或回复已更新，请重新核对。</span>
          <button className="btn" disabled={busy} onClick={flow.refresh}>
            已核对更新
          </button>
        </div>
      )}
      {error && (
        <span className="red" role="alert">
          {error}
        </span>
      )}
      <div className="actions">
        <select
          className="field"
          aria-label="回复信格式"
          disabled={busy}
          value={options.format}
          onChange={(e) => flow.format(e.target.value === 'docx' ? 'docx' : 'md')}
        >
          <option value="md">Markdown（.md）</option>
          <option value="docx">Word（.docx）</option>
        </select>
        <div className="fill" />
        <button className="btn" disabled={busy} onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={disabled} onClick={() => void flow.save()}>
          {busy ? '正在导出…' : '导出回复信'}
        </button>
      </div>
    </TaskPanel>
  )
}
