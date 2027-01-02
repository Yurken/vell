import { useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { TaskPanel } from '../../shared/ui'
import { paperTab } from '../../shared/model'
import type { LibraryProps } from '../library/shared'
import { topicIndex } from '../library/topics'
import { bytes } from './folder'
import { useFolderImport } from './useFolderImport'
import './folder.css'

type Props = Pick<LibraryProps, 'project' | 'edit' | 'go'> & { close: () => void }
export default function FolderDialog({ project, edit, go, close }: Props) {
  const { folder, selected, select, result, progress, choosing, error, ref, choose, files, start, stop } =
    useFolderImport(edit)
  const index = topicIndex(project.topics)
  const [target, setTarget] = useState(() => index.byTopic.get(project.libraryTopic ?? '')?.topic.id ?? '')
  const [subfolders, nest] = useState(true)
  const [root, setRoot] = useState(false)
  const [filter, search] = useState('')
  const [limit, more] = useState(40)
  const busy = progress !== undefined
  const entries = folder?.entries ?? []
  const shown = entries.filter((e) => e.relative.toLowerCase().includes(filter.trim().toLowerCase()))
  const all = !!shown.length && shown.every((e) => selected.has(e.id))
  const total = entries.reduce((n, e) => n + (selected.has(e.id) ? e.size : 0), 0)
  function change(retry = false) {
    search('')
    more(40)
    void choose(retry)
  }
  function toggle(ids: string[], checked: boolean) {
    const next = new Set(selected)
    for (const id of ids)
      if (checked) next.add(id)
      else next.delete(id)
    select(next)
  }
  return (
    <TaskPanel placement="wide"
      title="导入文件夹"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <input
        hidden
        ref={ref}
        type="file"
        multiple
        {...{ webkitdirectory: '' }}
        onChange={(e) => {
          files(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <div className="row">
        <span className="fill cut" title={project.name}>
          {project.name}
          {folder && ' / ' + folder.name}
        </span>
        {!busy && (
          <button className="btn" disabled={choosing} onClick={() => change()}>
            <FolderOpen />
            {choosing ? '正在扫描…' : folder ? '更换文件夹' : '选择文件夹'}
          </button>
        )}
      </div>
      {error && <span role="alert">{error}</span>}
      {result ? (
        <>
          <div role="status" className="row wrap">
            <span>新增 {result.added} 篇</span>
            {!!result.restored && <span>恢复 {result.restored} 篇</span>}
            {!!result.existing && <span>已存在 {result.existing} 份</span>}
            {!!result.failed.length && <span>失败 {result.failed.length} 份</span>}
            {!!result.pending.length && <span>未导入 {result.pending.length} 份</span>}
          </div>
          {!!result.failed.length && (
            <div className="folder-files">
              {result.failed.map((row) => (
                <div key={row.relative}>
                  <span>{row.relative}</span> · <span className="muted">{row.reason}</span>
                </div>
              ))}
            </div>
          )}
          <div className="actions">
            {!!(result.failed.length + result.pending.length) && (
              <button
                className="btn"
                disabled={choosing}
                title="重新选择原文件夹，自动勾选未导入的文件"
                onClick={() => change(true)}
              >
                重新选择并重试
              </button>
            )}
            {result.first && (
              <button
                className="btn"
                onClick={() => {
                  close()
                  go(paperTab(result.first!))
                }}
              >
                打开首篇
              </button>
            )}
            <button className="btn primary" onClick={close}>
              完成
            </button>
          </div>
        </>
      ) : busy ? (
        <div className="row">
          <progress className="fill" value={progress} max={selected.size} />
          <span role="status">
            {progress} / {selected.size}
          </span>
          <button className="btn" onClick={stop}>
            停止导入
          </button>
        </div>
      ) : (
        folder && (
          <>
            {(folder.skipped > 0 || !entries.length) && (
              <span className="muted">
                {[
                  entries.length ? '' : '未找到 PDF',
                  folder.skipped ? '已略过 ' + folder.skipped + ' 项' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            {folder.truncated && (
              <p className="hint">
                <strong>仅显示部分文件。</strong>请分批选择子文件夹。
              </p>
            )}
            {!!entries.length && (
              <>
                <div className="row">
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={all}
                      disabled={!shown.length}
                      onChange={() =>
                        toggle(
                          shown.map((e) => e.id),
                          !all,
                        )
                      }
                    />
                    {filter.trim() ? '全选匹配项' : '全选'}
                  </label>
                  <input
                    className="field fill"
                    aria-label="筛选文件"
                    placeholder="文件名或路径"
                    value={filter}
                    onChange={(e) => {
                      search(e.target.value)
                      more(40)
                    }}
                  />
                </div>
                <div className="folder-files" key={filter}>
                  {shown.slice(0, limit).map((row) => (
                    <label key={row.id} className="row">
                      <input
                        type="checkbox"
                        aria-label={row.relative}
                        checked={selected.has(row.id)}
                        onChange={(e) => toggle([row.id], e.target.checked)}
                      />
                      <span className="fill">{row.relative}</span>
                      <span className="muted">{bytes(row.size)}</span>
                    </label>
                  ))}
                  {!shown.length && <span className="muted">无匹配文件</span>}
                  {limit < shown.length && (
                    <button className="btn" onClick={() => more(limit + 60)}>
                      显示更多
                    </button>
                  )}
                </div>
                <label className="row">
                  归入主题
                  <select className="field fill" value={target} onChange={(e) => setTarget(e.target.value)}>
                    <option value="">项目根目录</option>
                    {index.rows.map((r) => (
                      <option key={r.topic.id} value={r.topic.id}>
                        {r.path}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="row wrap">
                  <label className="row">
                    <input type="checkbox" checked={root} onChange={(e) => setRoot(e.target.checked)} />
                    以文件夹名建立主题
                  </label>
                  {entries.some((e) => e.relative.includes('/')) && (
                    <label className="row">
                      <input type="checkbox" checked={subfolders} onChange={(e) => nest(e.target.checked)} />
                      按子文件夹创建主题
                    </label>
                  )}
                </div>
                <div className="row">
                  <span className="muted fill">
                    {selected.size} / {entries.length} 份 · {bytes(total)}
                  </span>
                  <button
                    className="btn primary"
                    disabled={choosing || !selected.size}
                    onClick={() => start({ target, subfolders, root: root ? folder.name : undefined })}
                  >
                    导入所选
                  </button>
                </div>
              </>
            )}
          </>
        )
      )}
    </TaskPanel>
  )
}
