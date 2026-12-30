import { useEffect, useState } from 'react'
import type { PrivacyLock } from '../../shared/model'
import { WarningNote } from '../../shared/ui'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { useLockAction } from './LockBoundary'
import { clearIndex } from '../search/cache'
import { available, errorText, verify } from './presence'

export function Privacy({ policy }: { policy?: PrivacyLock }) {
  const [reason, set] = useState<string>()
  const [saving, pending] = useState(false)
  const [message, note] = useState('')
  const [warning, ask] = useState(false)
  const lock = useLockAction()
  useEffect(() => {
    let alive = true
    void available().then((s) => {
      if (alive) set(s)
    })
    return () => {
      alive = false
    }
  }, [])
  async function update(next?: PrivacyLock) {
    if (saving) return
    pending(true)
    note('')
    try {
      if (!policy || !next) await verify(next ? 'enable' : 'disable')
      if (!(await store.flush())) throw Error('请先解决本机保存问题。')
      store.edit((w) => {
        w.privacyLock = next
      })
      if (!(await store.flush())) {
        store.edit((w) => {
          w.privacyLock = policy
        })
        throw Error('未能保存应用锁设置。')
      }
    } catch (e) {
      note(errorText(e))
    } finally {
      pending(false)
    }
  }
  return (
    <div className="pref-main">
      <div className="pref-group">
        <div className="row pref-row">
          <strong className="fill">应用锁</strong>
          {policy && (
            <button className="ghost" disabled={saving} onClick={lock}>
              立即锁定
            </button>
          )}
          <button
            className="btn"
            aria-describedby="privacy-lock-help"
            disabled={saving || (!policy && reason !== '')}
            onClick={() => void update(policy ? undefined : { idleMinutes: 5, onBlur: false })}
          >
            {saving ? '正在验证…' : policy ? '关闭应用锁' : '启用应用锁'}
          </button>
        </div>
        {reason ? (
          <p id="privacy-lock-help" className="hint">
            {reason}
          </p>
        ) : (
          <div className="field-group" id="privacy-lock-help">
            <p className="hint">启动和解锁时需要系统身份验证。</p>
            <WarningNote title="本机数据和备份未加密。">应用锁仅遮挡界面。</WarningNote>
          </div>
        )}
        {policy && (
          <>
            <label className="row pref-row">
              <span className="fill">闲置后锁定</span>
              <select
                disabled={saving}
                className="field"
                value={policy.idleMinutes}
                onChange={(e) =>
                  void update({
                    ...policy,
                    idleMinutes: Number(e.target.value) as PrivacyLock['idleMinutes'],
                  })
                }
              >
                {[1, 5, 15, 30, 0].map((n) => (
                  <option key={n} value={n}>
                    {n ? n + ' 分钟' : '仅手动'}
                  </option>
                ))}
              </select>
            </label>
            <label className="row">
              <input
                disabled={saving}
                type="checkbox"
                checked={policy.onBlur}
                onChange={(e) => void update({ ...policy, onBlur: e.target.checked })}
              />
              窗口失去焦点时锁定
            </label>
          </>
        )}
      </div>
      <div className="pref-group">
        <div className="row pref-row">
          <strong className="fill">本机检索索引</strong>
          {!warning ? (
            <button
              className="btn"
              aria-describedby="clear-index-hint"
              onClick={() => {
                ask(true)
                note('')
              }}
            >
              清除索引
            </button>
          ) : (
            <>
              <button className="ghost" onClick={() => ask(false)}>
                取消
              </button>
              <button
                className="btn"
                aria-describedby="clear-index-hint"
                onClick={() => {
                  ask(false)
                  void clearIndex().then(
                    () => note('检索索引已清除。'),
                    () => note('无法清除，请重试。'),
                  )
                }}
              >
                确认清除
              </button>
            </>
          )}
        </div>
        <p className="hint" id="clear-index-hint">
          清除<strong>所有项目</strong>的全文与向量索引。原件、笔记和标注会保留。
        </p>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  )
}
