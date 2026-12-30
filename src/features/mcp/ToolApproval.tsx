import { Dialog } from '../../shared/ui'
import { approve, useMcp } from './session'

export function ToolApproval() {
  const { request } = useMcp()
  if (!request) return null
  const decide = (allow: boolean) => void approve(request.id, allow)
  return (
    <Dialog title="允许调用外部工具？" onClose={() => decide(false)}>
      <div className="stack">
        <strong style={{ overflowWrap: 'anywhere' }}>
          {request.server} · {request.tool}
        </strong>
        <pre className="mcp-json">{JSON.stringify(request.arguments, null, 2)}</pre>
        <p className="hint" id="tool-use-hint">
          <strong>以上参数将发送给该服务。</strong>调用结果会返回当前模型。
        </p>
        <div className="actions">
          <button className="btn" data-focus onClick={() => decide(false)}>
            拒绝
          </button>
          <button className="btn primary" aria-describedby="tool-use-hint" onClick={() => decide(true)}>
            允许一次
          </button>
        </div>
      </div>
    </Dialog>
  )
}
