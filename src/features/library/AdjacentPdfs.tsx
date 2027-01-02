import { useRef } from 'react'
import { TaskPanel } from '../../shared/ui'
import { useAdjacentPdfs, type AdjacentProps } from './useAdjacentPdfs'

function directory(input: HTMLInputElement | null) {
  if (input) input.webkitdirectory = true
}
export function AdjacentPdfs(props: AdjacentProps) {
  const {
    preview,
    matches,
    show,
    selected,
    toggle,
    all,
    selectAll,
    progress,
    error,
    page,
    setPage,
    attach,
    cancel,
  } = useAdjacentPdfs(props)
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const busy = !!progress
  const pages = Math.ceil(matches.length / 25)
  return (
    <TaskPanel title="匹配 PDF" onClose={cancel}>
      <div className="row wrap">
        <input
          hidden
          ref={(element) => {
            directory(element)
            folder.current = element
          }}
          type="file"
          aria-label="PDF 目录"
          multiple
          onChange={(e) => {
            show(e.currentTarget.files)
            e.currentTarget.value = ''
          }}
        />
        <input
          hidden
          ref={files}
          type="file"
          aria-label="多份 PDF"
          accept=".pdf,application/pdf"
          multiple
          onChange={(e) => {
            show(e.currentTarget.files)
            e.currentTarget.value = ''
          }}
        />
        <button className="btn" disabled={busy} onClick={() => folder.current?.click()}>
          选择目录
        </button>
        <button className="btn" disabled={busy} onClick={() => files.current?.click()}>
          选择文件
        </button>
        <div className="fill" />
        {!!matches.length && (
          <button className="ghost" disabled={busy} onClick={selectAll}>
            {all ? '取消全选' : '全选匹配项'}
          </button>
        )}
      </div>
      {!preview ? (
        <div className="hint">按文件名匹配引用键或完整题名。确认后导入所选 PDF。</div>
      ) : (
        <div className="field-group" role="status">
          <span className="muted">
            {preview.count} 份 PDF · 匹配 {matches.length} 条
          </span>
          {preview.conflicts > 0 && (
            <span className="hint">
              <strong>{preview.conflicts} 条重名。</strong>请单独补充全文。
            </span>
          )}
        </div>
      )}
      {!!matches.length && (
        <div className="lib-options" key={page}>
          {matches.slice(page * 25, page * 25 + 25).map(({ row, index, file, by }) => (
            <label className="list-row lib-choice" key={index}>
              <input
                type="checkbox"
                className="lib-select"
                checked={selected.has(index)}
                disabled={busy}
                onChange={() => toggle(index)}
              />
              <span className="fill lib-match-file">
                <strong>{row.existing?.title ?? row.item.title}</strong>
                <span className="lib-meta">
                  {[row.item.authors, row.item.year, row.item.doi].filter(Boolean).join(' · ')}
                </span>
                <span className="lib-meta">
                  {file.name} · {by}匹配
                </span>
              </span>
              <span className="lib-meta">{row.existing ? '补充全文' : '新文献'}</span>
            </label>
          ))}
        </div>
      )}
      {error && (
        <div className="red" role="alert">
          {error}
        </div>
      )}
      <div className="row wrap">
        {pages > 1 && (
          <>
            <button className="ghost" disabled={busy || !page} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button className="ghost" disabled={busy || page + 1 >= pages} onClick={() => setPage(page + 1)}>
              下一页
            </button>
          </>
        )}
        <div className="fill" />
        <button className="btn" disabled={busy} onClick={cancel}>
          取消
        </button>
        <button className="btn primary" disabled={busy || !selected.size} onClick={() => void attach()}>
          {progress || '确认关联 · ' + selected.size}
        </button>
      </div>
    </TaskPanel>
  )
}
