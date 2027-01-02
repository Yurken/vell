import { TaskPanel } from '../../shared/ui'
import { FileButton } from '../../shared/FileButton'
import { useTexChanges, type TexProps } from './useTexChanges'
import { customTex } from './texWriter'

export function TexImport(props: TexProps & { close: () => void }) {
  const { review, selected, toggle, read, save, error, busy } = useTexChanges(props)
  return (
    <TaskPanel placement="wide" title="导入 TeX 修改" onClose={props.close}>
      <div className="row wrap">
        <FileButton select={read} label="TeX 文件" accept=".tex" disabled={busy}>
          {busy ? '正在核对…' : '选择 TeX 文件'}
        </FileButton>
        <span className="hint">
          {customTex(props.draft) ? '整份源码对照，应用前会保存当前版本。' : '仅限本稿导出的正文与公式。'}
        </span>
      </div>
      {review &&
        (review.changes.length ? (
          <div className="scroller results stack">
            {review.changes.map((change) => (
              <label className="stack tex-change" key={change.id}>
                <span className="row">
                  <input
                    type="checkbox"
                    aria-label={review.full ? '整份 LaTeX 源码' : '第 ' + (change.index + 1) + ' 段'}
                    checked={selected.has(change.id)}
                    onChange={() => toggle(change.id)}
                  />
                  {review.full ? '整份 LaTeX 源码' : '第 ' + (change.index + 1) + ' 段'}
                </span>
                <span className="muted">原文 {change.prior || '空白段落'}</span>
                <span>修改 {change.next}</span>
              </label>
            ))}
          </div>
        ) : (
          <div role="status">与当前文稿一致。</div>
        ))}
      {error && (
        <div className="red" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={props.close}>
          取消
        </button>
        <button className="btn primary" disabled={busy || !selected.size || !!error} onClick={save}>
          应用修改 · {selected.size}
        </button>
      </div>
    </TaskPanel>
  )
}
