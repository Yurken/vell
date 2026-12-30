import { useState } from 'react'
import { version } from '../../../package.json'
import { AnswerMarkdown } from '../assistant/AnswerMarkdown'
import { bytes } from '../imports/folder'
import { workspaceStore } from '../workspace/useWorkspace'
import {
  cancelUpdate,
  checkAppUpdate,
  downloadUpdate,
  installUpdate,
  setStartupUpdates,
  startupUpdates,
  useAppUpdates,
} from './appUpdates'

export function AppUpdate({ open, busy }: { open: (url: string) => void; busy: boolean }) {
  const { phase, release, transfer, error } = useAppUpdates()
  const percent = transfer?.percent
  const [startup, setStartup] = useState(startupUpdates)
  const [preferenceError, failed] = useState(false)
  const available = release?.status === 'available'
  const downloading = phase === 'downloading' || phase === 'cancelling'
  const ready = phase === 'ready'
  const installing = phase === 'installing'
  return (
    <div className="pref-group">
      <div className="row wrap">
        <strong className="fill">Vell {version}</strong>
        <button
          className="btn"
          disabled={phase !== 'idle' && !ready}
          onClick={() => void (ready ? cancelUpdate() : checkAppUpdate().catch(() => {}))}
        >
          {phase === 'checking' ? '正在检查…' : ready ? '移除下载' : '检查更新'}
        </button>
      </div>
      {release && (
        <div className="pref-group">
          <div className="row wrap" role="status">
            <span className="fill">
              {available
                ? installing
                  ? '正在安装，即将重启…'
                  : ready
                    ? 'Vell ' + release.latestVersion + ' 已通过签名校验'
                    : '发现新版本 ' + release.latestVersion
                : release.status === 'current'
                  ? '已是最新版本'
                  : '当前版本高于 GitHub 正式版 ' + release.latestVersion}
            </span>
            {available && release.canInstall && !installing && (
              downloading ? (
                <button className="btn" disabled={phase === 'cancelling'} onClick={() => void cancelUpdate()}>
                  {phase === 'cancelling' ? '正在取消…' : '取消下载'}
                </button>
              ) : (
                <button
                  className="btn primary"
                  onClick={() => void (ready ? installUpdate(workspaceStore, busy) : downloadUpdate())}
                >
                  {ready ? '安装并重启' : '下载更新'}
                </button>
              )
            )}
            {available && !release.canInstall && (
              <button className="btn primary" onClick={() => open(release.downloadUrl ?? release.releaseUrl)}>
                {release.downloadUrl ? '下载安装包' : '查看发布页'}
              </button>
            )}
          </div>
          {available && release.canInstall && !!release.fullBytes && !ready && !installing && (
            <span className="hint" aria-live="polite">
              {release.deltaBytes
                ? transfer?.delta === false
                  ? '已切换到完整包 · ' + bytes(release.fullBytes)
                  : '增量更新 ' + bytes(release.deltaBytes) + ' · 节省 ' + bytes(release.fullBytes - release.deltaBytes)
                : '完整更新 ' + bytes(release.fullBytes)}
            </span>
          )}
          {downloading && (
            <div className="row">
              <progress className="fill" aria-label="下载更新" value={percent} max={100} />
              <span className="hint">{percent === undefined ? '正在下载…' : percent + '%'}</span>
            </div>
          )}
          {available && !release.canInstall && (
            <span className="hint">
              {release.downloadUrl ? '此版本需从 GitHub 下载后手动安装。' : '暂未找到适用于本机的安装包。'}
            </span>
          )}
          {available && release.notes.trim() && (
            <div className="release-notes scroller" role="region" aria-label="更新说明" tabIndex={0}>
              <AnswerMarkdown text={release.notes} />
            </div>
          )}
        </div>
      )}
      {error && <span role="alert" className="red">{error}</span>}
      <label className="row">
        <input
          type="checkbox"
          checked={startup}
          onChange={(event) => {
            try {
              setStartupUpdates(event.target.checked)
              setStartup(event.target.checked)
              failed(false)
            } catch {
              failed(true)
            }
          }}
        />
        启动时检查更新
      </label>
      {preferenceError && <span role="alert">无法保存启动设置，请检查本机存储权限。</span>}
    </div>
  )
}
