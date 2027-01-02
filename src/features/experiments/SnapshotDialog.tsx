import { useState } from 'react'
import { FolderOpen, FolderOutput } from 'lucide-react'
import { TaskPanel, WarningNote } from '../../shared/ui'
import type { CodeFile, CodeSnapshot, EditProject, Project } from '../../shared/model'
import { CaptureFiles } from './CaptureFiles'
import { SnapshotFiles } from './SnapshotFiles'
import { fileSize, snapshotSize, validSnapshots } from './snapshotData'
import { useCodeSnapshot } from './useCodeSnapshot'
import type { LocalDirectory } from './useExperimentDirectory'

type Props = {
  project: Project
  directory?: LocalDirectory
  edit: EditProject
  onClose: () => void
  record: (snapshot: CodeSnapshot) => void
  openRun: (id: string) => void
  importLog: (file: CodeFile, id: string) => void
}

export function SnapshotDialog({ project, directory, edit, onClose, record, openRun, importLog }: Props) {
  const host = useCodeSnapshot()
  const { listing, preview, desktop, busy, cancel, setPreview } = host
  const [current, setCurrent] = useState('')
  const [baselineId, setBaselineId] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [saveError, setSaveError] = useState('')
  const snapshots = project.codeSnapshots ?? []
  const snapshot = snapshots.find((s) => s.id === current) ?? snapshots[0]
  const baseline = snapshots.find((s) => s.id === baselineId && s.id !== snapshot?.id)
  const runs = project.runs.filter((r) => r.codeSnapshotId === snapshot?.id)
  const duplicate = !!preview && snapshots.some((s) => s.name === preview.name.trim())
  function select(id: string) {
    setCurrent(id)
    setDeleting(false)
    setBaselineId('')
    host.clear()
  }
  function save() {
    if (!preview || !preview.name.trim() || duplicate) return
    const item = { ...preview, name: preview.name.trim() }
    let saved = false
    edit((p) => {
      const next = [item, ...(p.codeSnapshots ?? [])]
      if (validSnapshots(next)) {
        p.codeSnapshots = next
        saved = true
      }
    })
    if (!saved) return setSaveError('快照容量或内容校验失败，请减少文件后重试。')
    setSaveError('')
    cancel()
    select(item.id)
  }
  function remove() {
    if (!snapshot || runs.length) return
    edit((p) => {
      if (!p.runs.some((r) => r.codeSnapshotId === snapshot.id)) {
        p.codeSnapshots = p.codeSnapshots?.filter((s) => s.id !== snapshot.id)
      }
    })
    select('')
  }
  return (
    <TaskPanel placement="wide" title={preview ? '确认快照' : listing ? '选择文件' : '代码快照'} onClose={onClose}>
      <div className="stack exp-code">
        {listing ? (
          <CaptureFiles
            key={listing.token}
            listing={listing}
            used={snapshots.reduce((n, item) => n + snapshotSize(item), 0)}
            choose={host.choose}
            read={host.read}
            cancel={cancel}
            busy={!!busy}
          />
        ) : preview ? (
          <>
            <label>
              快照名称
              <input
                className="field"
                maxLength={100}
                data-focus
                value={preview.name}
                onChange={(e) => setPreview({ ...preview, name: e.target.value })}
              />
            </label>
            {duplicate && (
              <div className="red" role="alert">
                快照名称已存在。
              </div>
            )}
            {saveError && (
              <div className="red" role="alert">
                {saveError}
              </div>
            )}
            <SnapshotFiles
              snapshot={preview}
              remove={(path) =>
                setPreview({ ...preview, files: preview.files.filter((f) => f.path !== path) })
              }
            />
            <WarningNote id="snapshot-risk" title="所选文件会随项目一起备份。">
              保存前请移除凭据和其他敏感信息。
            </WarningNote>
            <div className="actions">
              <span className="muted fill">
                {preview.files.length} 项 · {fileSize(snapshotSize(preview))}
              </span>
              <button
                className="btn"
                onClick={() => {
                  setSaveError('')
                  cancel()
                }}
              >
                取消
              </button>
              <button
                className="btn primary"
                aria-describedby="snapshot-risk"
                onClick={save}
                disabled={!preview.name.trim() || duplicate}
              >
                保存快照
              </button>
            </div>
          </>
        ) : (
          <>
            {!snapshot && !busy && (
              <div className="empty">
                {desktop
                  ? '选择代码、配置或日志，保存本次实验使用的文件。'
                  : '在 Vell 桌面端选择本地代码目录。'}
              </div>
            )}
            <div className="row wrap">
              {snapshot && (
                <label className="fill">
                  当前快照
                  <select
                    className="field"
                    value={snapshot.id}
                    disabled={!!busy}
                    onChange={(e) => select(e.target.value)}
                  >
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {snapshots.length > 1 && (
                <label className="fill">
                  对比基准
                  <select
                    className="field"
                    value={baseline?.id ?? ''}
                    onChange={(e) => setBaselineId(e.target.value)}
                  >
                    <option value="">不对比</option>
                    {snapshots
                      .filter((s) => s.id !== snapshot.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {desktop && directory && (
                <button
                  className="btn exp-code-choose"
                  disabled={!!busy}
                  title={directory.name}
                  onClick={() => {
                    setDeleting(false)
                    host.list(directory)
                  }}
                >
                  <FolderOpen />
                  使用关联目录
                </button>
              )}
              {desktop && (
                <button
                  className={'btn exp-code-choose' + (snapshot || directory ? '' : ' primary')}
                  disabled={!!busy}
                  onClick={() => {
                    setDeleting(false)
                    host.choose()
                  }}
                >
                  <FolderOpen />
                  {directory ? '其他目录' : '选择代码目录'}
                </button>
              )}
            </div>
            {snapshot && (
              <>
                <div className="quiet">
                  {new Date(snapshot.created).toLocaleString('zh-CN')} · {snapshot.files.length} 个文件 ·{' '}
                  {fileSize(snapshotSize(snapshot))}
                </div>
                <SnapshotFiles
                  key={snapshot.id}
                  snapshot={snapshot}
                  baseline={baseline}
                  importLog={(file) => importLog(file, snapshot.id)}
                />
                {!!runs.length && (
                  <div className="row wrap exp-code-runs">
                    <span className="muted">关联实验</span>
                    {runs.map((r) => (
                      <button className="link" key={r.id} onClick={() => openRun(r.id)}>
                        {r.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="actions">
                  {deleting ? (
                    <>
                      <span className="fill">删除该快照及全部快照文件？原目录会保留。</span>
                      <button className="btn" onClick={() => setDeleting(false)}>
                        取消
                      </button>
                      <button className="btn red" onClick={remove}>
                        确认删除
                      </button>
                    </>
                  ) : (
                    <>
                      {!runs.length && (
                        <button className="ghost" onClick={() => setDeleting(true)} disabled={!!busy}>
                          删除快照
                        </button>
                      )}
                      <span className="fill" />
                      {desktop && (
                        <button className="btn" disabled={!!busy} onClick={() => host.exportTo(snapshot)}>
                          <FolderOutput />
                          导出到新目录
                        </button>
                      )}
                      <button className="btn primary" disabled={!!busy} onClick={() => record(snapshot)}>
                        用此快照记录实验
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {(busy || host.exported) && (
          <div role="status" className="muted">
            {busy || host.exported}
          </div>
        )}
        {host.error && (
          <div role="alert" className="red">
            {host.error}
          </div>
        )}
      </div>
    </TaskPanel>
  )
}
