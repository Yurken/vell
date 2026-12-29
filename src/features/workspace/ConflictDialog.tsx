import { useEffect, useState } from 'react'
import { Dialog } from '../../shared/ui'
import { workspaceStore as store } from './useWorkspace'
import { prepareConflict, conflictError, type ConflictPlan } from './conflict'

export default function ConflictDialog({ onClose }: { onClose: () => void }) {
  const [plan, show] = useState<ConflictPlan>()
  const [error, report] = useState('')
  const [attempt, retry] = useState(0)
  const [writing, setWriting] = useState(false)
  useEffect(() => {
    let active = true
    void store
      .conflictSnapshot()
      .then(prepareConflict)
      .then((result) => {
        if (active) show(result)
      })
      .catch((e) => {
        if (active) report(conflictError(e))
      })
    return () => {
      active = false
    }
  }, [attempt])
  async function apply() {
    if (!plan || writing) return
    setWriting(true)
    try {
      await store.resolveConflict(plan)
    } catch (e) {
      report(conflictError(e))
      show(undefined)
      setWriting(false)
    }
  }
  return (
    <Dialog
      title="处理保存冲突"
      onClose={() => {
        if (!writing) onClose()
      }}
    >
      {error ? (
        <p role="alert">{error}</p>
      ) : !plan ? (
        <p>正在读取本机版本…</p>
      ) : (
        <>
          {plan.added.length ? (
            <>
              <p>保留本机版本，将本窗口改过的项目另存为副本。</p>
              <div className="scroller results">
                {plan.added.map((p) => (
                  <div className="list-row" key={p.id}>
                    <strong className="fill cut" title={p.name}>
                      {p.name}
                    </strong>
                    <span className="muted">
                      {p.papers.length} 篇文献 · {p.notes.length} 条笔记 · {p.drafts.length} 篇文稿
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p>本窗口没有需要另存的项目。载入本机最新版本后可继续编辑。</p>
          )}
          {plan.settingsChanged && <p>本窗口的设置也有变化。继续后将使用本机已保存的设置。</p>}
        </>
      )}
      <div className="actions">
        <button className="btn" data-focus disabled={writing} onClick={onClose}>
          取消
        </button>
        {error ? (
          <button
            className="btn primary"
            onClick={() => {
              report('')
              retry((n) => n + 1)
            }}
          >
            重新核对
          </button>
        ) : (
          plan && (
            <button className="btn primary" disabled={writing} onClick={apply}>
              {writing ? '正在处理…' : plan.added.length ? '另存为项目副本' : '载入本机版本'}
            </button>
          )
        )}
      </div>
    </Dialog>
  )
}
