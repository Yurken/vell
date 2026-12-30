import { useState } from 'react'

export type Account = { server: string; username: string; password: string }
type Props = {
  busy: boolean
  cannotUpload: boolean
  upload: (account: Account) => Promise<void>
  list: (account: Account, show: (names: string[]) => void) => Promise<void>
  preview: (account: Account, name: string) => Promise<void>
}
const blank = { server: '', username: '', password: '' }

export function WebDavPanel({ busy, upload, list, preview, cannotUpload }: Props) {
  const [enabled, setEnabled] = useState(false)
  const [account, setAccount] = useState(blank)
  const [files, setFiles] = useState<string[]>([])
  const disabled = busy || !account.server.trim() || !account.username.trim() || !account.password
  function update(value: Account) {
    setAccount(value)
    setFiles([])
  }
  return (
    <div className="stack">
      <div className="field-group">
        <label className="row">
          <input
            type="checkbox"
            checked={enabled}
            aria-describedby={enabled ? 'webdav-help' : undefined}
            disabled={busy}
            onChange={(e) => {
              setEnabled(e.target.checked)
              update(blank)
            }}
          />
          本次使用 WebDAV
        </label>
        {enabled && (
          <p className="hint hint-parts" id="webdav-help">
            <strong>仅手动连接，关闭后清除凭据。</strong>
            <span>备份保存在 Vell-v1 目录，每份上限 128 MiB。</span>
          </p>
        )}
      </div>
      {enabled && (
        <>
          <label>
            HTTPS 目录
            <input
              className="field"
              type="url"
              value={account.server}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://"
              onChange={(e) => update({ ...blank, server: e.target.value })}
            />
          </label>
          <label>
            账号
            <input
              className="field"
              autoComplete="off"
              value={account.username}
              disabled={busy}
              spellCheck={false}
              onChange={(e) => update({ ...account, username: e.target.value, password: '' })}
            />
          </label>
          <label>
            应用密码
            <input
              className="field"
              type="password"
              autoComplete="new-password"
              value={account.password}
              disabled={busy}
              onChange={(e) => update({ ...account, password: e.target.value })}
            />
          </label>
          <div className="row">
            <button
              className="btn"
              aria-describedby="backup-risk"
              disabled={disabled || cannotUpload}
              onClick={() => {
                setFiles([])
                void upload(account)
              }}
            >
              上传备份…
            </button>
            <button
              className="btn"
              disabled={disabled}
              onClick={() => {
                setFiles([])
                void list(account, setFiles)
              }}
            >
              查看远端备份
            </button>
          </div>
          {files.length > 0 && (
            <div style={{ maxHeight: '24vh', overflow: 'auto' }}>
              {files.map((name) => (
                <button
                  className="list-row"
                  key={name}
                  disabled={disabled}
                  onClick={() => preview(account, name)}
                >
                  <span className="fill">{new Date(Number(name.slice(0, 13))).toLocaleString()}</span>
                  <span className="muted">{name.slice(14, 22)}</span>预览
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
