import { useState } from 'react'
import { Eye, EyeOff, Plus } from 'lucide-react'
import { IconButton, WarningNote } from '../../shared/ui'
import { entries, readConfig } from './config'
import type { Config } from './session'
import type { Workspace } from '../../shared/model'
import { authorize, connect, disconnect, manualCall, useMcp, type Remote, type RemoteTool } from './session'
import { object } from './access'
import { useOperation } from './useOperation'

function parse(text: string) {
  try {
    const value: unknown = JSON.parse(text || '{}')
    if (object(value)) return value
  } catch {
    /* show the same validation for syntax and shape */
  }
  throw Error('请输入 JSON 对象')
}
function lines(text: string) {
  if (text.trim().startsWith('[')) {
    let v: unknown
    try {
      v = JSON.parse(text)
    } catch {
      throw Error('参数数组格式无效')
    }
    if (!Array.isArray(v) || !v.every((s) => typeof s === 'string')) throw Error('请填写字符串数组')
    return v
  }
  return text.split(/\r?\n/).filter(Boolean)
}

function ImportConfig({ fill, cancel }: { fill: (config: Config) => void; cancel: () => void }) {
  const [raw, change] = useState('')
  const [choices, select] = useState<[string, unknown][]>([])
  const [index, choose] = useState(0)
  const { error, run } = useOperation()
  return (
    <form
      className="pref-group mcp-fields"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const list = choices.length ? choices : entries(raw)
          if (list.length > 1 && !choices.length) {
            select(list)
            return
          }
          fill(readConfig(...list[index]))
        })
      }}
    >
      <input
        type="password"
        className="field"
        aria-label="MCP 配置 JSON"
        placeholder="粘贴 MCP 配置 JSON"
        autoComplete="off"
        autoFocus
        required
        value={raw}
        onChange={(e) => {
          change(e.target.value)
          select([])
          choose(0)
        }}
      />
      {choices.length > 0 && (
        <select
          className="field"
          aria-label="选择服务"
          value={index}
          onChange={(e) => choose(Number(e.target.value))}
        >
          {choices.map(([name], i) => (
            <option key={i} value={i}>
              {name}
            </option>
          ))}
        </select>
      )}
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={cancel}>
          取消
        </button>
        <button type="submit" className="btn primary" disabled={!raw.trim()}>
          填入配置
        </button>
      </div>
    </form>
  )
}

function Connect({ cancel }: { cancel: () => void }) {
  const [importing, paste] = useState(false)
  const [visible, reveal] = useState(false)
  const [name, setName] = useState('')
  const [stdio, transport] = useState(false)
  const [url, address] = useState('')
  const [token, secret] = useState('')
  const [program, path] = useState('')
  const [args, params] = useState('')
  const [env, variables] = useState('')
  const { run, busy, error } = useOperation()
  function fill(config: Config) {
    setName(config.name)
    transport(config.transport === 'stdio')
    address(config.url ?? '')
    secret(config.token ?? '')
    path(config.command ?? '')
    params(config.args?.length ? JSON.stringify(config.args) : '')
    variables(config.env && Object.keys(config.env).length ? JSON.stringify(config.env) : '')
    reveal(false)
    paste(false)
  }
  if (importing) return <ImportConfig fill={fill} cancel={() => paste(false)} />
  async function add() {
    const base = { name: name.trim() }
    if (stdio) {
      const vars = parse(env)
      if (Object.values(vars).some((v) => typeof v !== 'string')) throw Error('环境变量的值应为字符串')
      await connect({
        ...base,
        transport: 'stdio',
        command: program.trim(),
        args: lines(args),
        env: vars as Record<string, string>,
      })
    } else await connect({ ...base, transport: 'http', url: url.trim(), token: token.trim() || undefined })
    cancel()
  }
  return (
    <form
      className="pref-group mcp-fields"
      onSubmit={(e) => {
        e.preventDefault()
        void run(add)
      }}
    >
      <div className="row">
        <input
          className="field fill"
          aria-label="服务名称"
          placeholder="服务名称"
          maxLength={80}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          className="field mcp-transport"
          aria-label="传输方式"
          value={stdio ? 'stdio' : 'http'}
          onChange={(e) => transport(e.target.value === 'stdio')}
        >
          <option value="http">Streamable HTTP</option>
          <option value="stdio">本机 stdio</option>
        </select>
      </div>
      {stdio ? (
        <>
          <input
            className="field"
            aria-label="程序路径"
            placeholder="程序路径"
            required
            value={program}
            onChange={(e) => path(e.target.value)}
          />
          <textarea
            className="field"
            aria-label="启动参数"
            placeholder="启动参数，每行一个或填写 JSON 数组"
            rows={2}
            value={args}
            onChange={(e) => params(e.target.value)}
          />
          <div className="row">
            <input
              className="field fill"
              type={visible ? 'text' : 'password'}
              autoComplete="off"
              aria-label="环境变量"
              placeholder="环境变量（可选，JSON 对象）"
              value={env}
              onChange={(e) => variables(e.target.value)}
            />
            {env && (
              <IconButton label={visible ? '隐藏环境变量' : '显示环境变量'} onClick={() => reveal(!visible)}>
                {visible ? <EyeOff /> : <Eye />}
              </IconButton>
            )}
          </div>
          <WarningNote id="mcp-program-risk" title="本机程序可以访问文件和网络。">
            启动前请核对程序路径、参数和环境变量。
          </WarningNote>
        </>
      ) : (
        <>
          <input
            className="field"
            type="url"
            aria-label="服务地址"
            placeholder="https://example.org/mcp"
            required
            value={url}
            onChange={(e) => address(e.target.value)}
          />
          <input
            className="field"
            type="password"
            autoComplete="off"
            aria-label="Bearer 令牌"
            placeholder="Bearer 令牌（可选）"
            value={token}
            onChange={(e) => secret(e.target.value)}
          />
        </>
      )}
      <div className="actions">
        <button type="button" className="ghost" disabled={busy} onClick={() => paste(true)}>
          粘贴配置
        </button>
        <span className="fill" />
        <button type="button" className="btn" disabled={busy} onClick={cancel}>
          取消
        </button>
        <button
          type="submit"
          className="btn primary"
          aria-describedby={stdio ? 'mcp-program-risk' : undefined}
          disabled={busy || !name.trim() || !(stdio ? program : url).trim()}
        >
          {busy ? '正在连接…' : stdio ? '启动并连接' : '连接'}
        </button>
      </div>
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

function TestTool({ remote, tool }: { remote: Remote; tool: RemoteTool }) {
  const [args, update] = useState('{}')
  const [result, show] = useState('')
  const { busy, run, error } = useOperation()
  return (
    <div className="pref-group">
      <details>
        <summary>参数定义</summary>
        <pre className="mcp-json">{JSON.stringify(tool.inputSchema, null, 2)}</pre>
      </details>
      <textarea
        className="field"
        rows={3}
        value={args}
        aria-label="调用参数"
        onChange={(e) => update(e.target.value)}
      />
      <div className="actions">
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              show('')
              const reply = await manualCall(remote.id, tool.name, parse(args))
              show(JSON.stringify(reply, null, 2))
            })
          }
        >
          {busy ? '调用中…' : '执行一次'}
        </button>
      </div>
      {error && (
        <span className="red" role="alert">
          {error}
        </span>
      )}
      {result && (
        <pre className="mcp-json" aria-label="调用结果">
          {result}
        </pre>
      )}
    </div>
  )
}
function Service({ remote, offline }: { remote: Remote; offline: boolean }) {
  const [query, filter] = useState('')
  const [test, select] = useState('')
  const { busy, error, run } = useOperation()
  const tools = remote.tools.filter((t) =>
    [t.name, t.description].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <div className="pref-group">
      <div className="row">
        <strong className="fill cut">{remote.name}</strong>
        <span className="quiet">
          {remote.allowed.length} / {remote.tools.length}
        </span>
        <button className="ghost" disabled={busy} onClick={() => void run(() => disconnect(remote.id))}>
          断开
        </button>
      </div>
      {offline && !remote.local && (
        <p className="hint">
          <strong>对话中暂不可用。</strong>请在模型设置中关闭「仅连接本机模型」。
        </p>
      )}
      {remote.tools.length > 6 && (
        <input
          type="search"
          className="field"
          aria-label="筛选工具"
          placeholder="筛选工具"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      )}
      {!tools.length && <p className="muted">{query ? '没有匹配的工具' : '服务未提供工具'}</p>}
      <div className="mcp-tool-list scroller">
        {tools.map((tool) => {
          const checked = remote.allowed.includes(tool.name)
          return (
            <div key={tool.name} className="mcp-tool">
              <div className="row">
                <label className="row fill">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy}
                    onChange={() =>
                      void run(async () => {
                        await authorize(
                          remote.id,
                          checked
                            ? remote.allowed.filter((t) => t !== tool.name)
                            : [...remote.allowed, tool.name],
                        )
                        if (test === tool.name) select('')
                      })
                    }
                  />
                  <span>{tool.name}</span>
                </label>
                {checked && (
                  <button
                    className="ghost"
                    aria-expanded={test === tool.name}
                    onClick={() => select(test === tool.name ? '' : tool.name)}
                  >
                    {test === tool.name ? '收起' : '调用'}
                  </button>
                )}
              </div>
              {tool.description && <p className="hint">{tool.description}</p>}
              {test === tool.name && checked && <TestTool remote={remote} tool={tool} />}
            </div>
          )
        })}
      </div>
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
    </div>
  )
}
export function ExternalServers({ settings }: { settings: Workspace['settings'] }) {
  const { remotes } = useMcp()
  const [editing, edit] = useState(!remotes.length)
  return (
    <>
      {settings.tools === false && (
        <p className="hint">如需在对话中使用工具，请在模型设置中允许调用 MCP 工具。</p>
      )}
      {remotes.map((r) => (
        <Service key={r.id} remote={r} offline={settings.offline} />
      ))}
      {editing ? (
        <Connect cancel={() => edit(false)} />
      ) : (
        <button className="btn" onClick={() => edit(true)}>
          <Plus />
          添加服务
        </button>
      )}
      <p className="hint">
        模型可见已选工具的定义。<strong>每次调用需确认。</strong>锁定或退出后断开。
      </p>
    </>
  )
}
