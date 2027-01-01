import { useState } from 'react'
import { Check, Copy, Eye, EyeOff } from 'lucide-react'
import { IconButton, WarningNote } from '../../shared/ui'
import type { Workspace } from '../../shared/model'
import { workspaceStore } from '../workspace/useWorkspace'
import { projectNames } from '../workspace/projectNames'
import { share, stopSharing, useMcp } from './session'
import { ExternalServers } from './ExternalServers'
import { useOperation } from './useOperation'
import './mcp.css'

function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const [show, reveal] = useState(false)
  const { copied, copy, error } = useOperation()
  return (
    <div className="mcp-copy">
      <div>{label}</div>
      <div className="row">
        <input
          className="field fill"
          aria-label={label}
          type={secret && !show ? 'password' : 'text'}
          autoComplete="off"
          readOnly
          value={value}
          onClick={(e) => e.currentTarget.select()}
        />
        {secret && (
          <IconButton label={show ? '隐藏令牌' : '显示令牌'} onClick={() => reveal(!show)}>
            {show ? <EyeOff /> : <Eye />}
          </IconButton>
        )}
        <IconButton label={'复制' + label} onClick={() => void copy(value)}>
          {copied ? <Check /> : <Copy />}
        </IconButton>
      </div>
      {error && (
        <span role="alert" className="red">
          {error}
        </span>
      )}
    </div>
  )
}
function Sharing({ workspace }: { workspace: Workspace }) {
  const { host } = useMcp()
  const [scope, setScope] = useState(workspace.active)
  const [write, enableWrite] = useState(false)
  const [privateRecords, include] = useState(false)
  const [port, setPort] = useState('')
  const { run, busy, error, copy, copied } = useOperation()
  const names = projectNames(workspace.projects)
  const config =
    host &&
    JSON.stringify(
      {
        mcpServers: {
          vell: { type: 'http', url: host.url, headers: { Authorization: 'Bearer ' + host.token } },
        },
      },
      null,
      2,
    )
  return (
    <div className="pref-group mcp-fields">
      {host && config ? (
        <>
          <div className="row">
            <strong className="cut fill">
              {host.access.projectId ? (names.get(host.access.projectId) ?? '项目已移除') : '全部项目'} ·{' '}
              {host.access.write ? '读写' : '只读'}
            </strong>
            <button className="btn" disabled={busy} onClick={() => void run(stopSharing)}>
              停止共享
            </button>
          </div>
          <CopyField label="MCP 地址" value={host.url} />
          <CopyField label="访问令牌" value={host.token} secret />
          <WarningNote id="mcp-token-hint" title="配置含访问令牌，请仅交给受信任的客户端。">
            停止共享、锁定或退出后令牌失效。
          </WarningNote>
          <div className="row">
            <span className="muted fill">
              仅本机 · {host.access.privateRecords ? '含对话、记忆、日志与代码' : '不含对话、记忆、日志与代码'}
            </span>
            <button className="btn" aria-describedby="mcp-token-hint" onClick={() => void copy(config)}>
              {copied ? <Check /> : <Copy />}
              {copied ? '已复制' : '复制连接配置'}
            </button>
          </div>
          <details>
            <summary>Streamable HTTP 配置</summary>
            <textarea
              className="field mcp-config"
              aria-label="连接配置"
              readOnly
              value={config}
              onClick={(e) => e.currentTarget.select()}
            />
          </details>
        </>
      ) : (
        <>
          <label className="row pref-row">
            <span className="fill">共享范围</span>
            <select
              className="field"
              aria-label="共享范围"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              {workspace.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {names.get(p.id)}
                </option>
              ))}
              <option value="">全部项目</option>
            </select>
          </label>
          <div className="field-group">
            <label className="row pref-row">
              <span className="fill">访问权限</span>
              <select
                className="field"
                aria-label="访问权限"
                aria-describedby="mcp-access-hint"
                value={write ? 'write' : 'read'}
                onChange={(e) => enableWrite(e.target.value === 'write')}
              >
                <option value="read">只读</option>
                <option value="write">读写</option>
              </select>
            </label>
            {write ? (
              <WarningNote id="mcp-access-hint" title="持有令牌的客户端可直接修改所选项目，变更立即保存。">
                Git、Codex、联网、选择文件、导出和备份仍需逐次确认。
              </WarningNote>
            ) : (
              <p className="hint" id="mcp-access-hint">
                持有令牌的客户端可读取所选项目的研究资料和 PDF 正文。
              </p>
            )}
          </div>
          <label className="row pref-row">
            <span className="fill">本机端口</span>
            <input
              className="field inline-value mcp-port"
              type="number"
              min="1"
              max="65535"
              placeholder="自动分配"
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </label>
          <div className="field-group">
            <label className="row">
              <input
                type="checkbox"
                checked={privateRecords}
                onChange={(e) => include(e.target.checked)}
                aria-describedby={write ? 'mcp-private-hint' : undefined}
              />
              包含助手对话、项目记忆、实验日志和代码快照
            </label>
            {write && (
              <p className="hint" id="mcp-private-hint">
                勾选后，客户端也可请求修改记忆以及执行 Git 和 Codex 操作。
              </p>
            )}
          </div>
          <div className="actions">
            <span className="hint fill">仅本机 · 锁定或退出后关闭</span>
            <button
              className="btn primary"
              aria-describedby="mcp-access-hint"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const n = Number(port)
                  if (port && (!Number.isInteger(n) || n < 1 || n > 65535))
                    throw Error('端口应在 1 到 65535 之间')
                  await share(workspaceStore, { projectId: scope || undefined, write, privateRecords }, n)
                })
              }
            >
              {busy ? '正在开启…' : '开启共享'}
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export function McpSettings({ workspace }: { workspace: Workspace }) {
  const { host, remotes } = useMcp()
  const [external, choose] = useState(!host && remotes.length > 0)
  return (
    <div className="mcp-settings pref-main">
      <div className="row mcp-nav">
        <button aria-pressed={!external} onClick={() => choose(false)}>
          共享 Vell{host ? ' · 已开启' : ''}
        </button>
        <button aria-pressed={external} onClick={() => choose(true)}>
          外部服务{remotes.length ? ' · ' + remotes.length : ''}
        </button>
      </div>
      {external ? <ExternalServers settings={workspace.settings} /> : <Sharing workspace={workspace} />}
    </div>
  )
}
