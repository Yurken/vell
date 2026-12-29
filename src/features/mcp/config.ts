import { object } from './access'
import type { Config } from './session'

export function entries(raw: string): [string, unknown][] {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw Error('请粘贴有效的 JSON 配置')
  }
  if (object(json)) {
    if (object(json.mcpServers) && Object.keys(json.mcpServers).length) return Object.entries(json.mcpServers)
    if (json.url || json.command) return [[typeof json.name === 'string' ? json.name : '', json]]
  }
  throw Error('未找到 MCP 服务，请检查 mcpServers、url 或 command 字段')
}

function strings(value: unknown): Record<string, string> {
  if (!object(value) || Object.values(value).some((v) => typeof v !== 'string'))
    throw Error('环境变量和请求头的值应为字符串')
  return value as Record<string, string>
}

// Import into editable fields only. Never execute a pasted command or silently discard unsupported options.
export function readConfig(name: string, spec: unknown): Config {
  if (!object(spec) || !!spec.command === !!spec.url) throw Error('每个服务需指定一个 url 或 command')
  if (name.length > 80 || /[\r\n]/.test(name)) throw Error('服务名称无效')
  const supported = (keys: string[]) => {
    const extra = Object.keys(spec).find((k) => !['type', 'name', 'transport', ...keys].includes(k))
    if (extra) throw Error('不支持配置项 ' + extra.slice(0, 64))
  }
  const protocol = spec.type ?? spec.transport
  if (typeof spec.command === 'string' && spec.command.trim()) {
    if (protocol && protocol !== 'stdio') throw Error('本机程序仅支持 stdio')
    supported(['command', 'args', 'env'])
    if (/[\r\n]/.test(spec.command)) throw Error('程序路径不能换行')
    const args: unknown = spec.args ?? []
    if (!Array.isArray(args) || !args.every((a) => typeof a === 'string')) throw Error('args 应为字符串数组')
    return { name, transport: 'stdio', command: spec.command, args, env: strings(spec.env ?? {}) }
  }
  if (typeof spec.url !== 'string' || !spec.url.trim() || /[\r\n]/.test(spec.url))
    throw Error('请检查服务地址')
  if (protocol && !['http', 'streamable-http', 'streamableHttp'].includes(String(protocol)))
    throw Error('远端服务仅支持 Streamable HTTP')
  supported(['url', 'headers', 'token'])
  const headers = Object.entries(strings(spec.headers ?? {}))
  if (headers.length) {
    const [key, value] = headers[0]
    const match = /^Bearer +([^\s]+)$/i.exec(value)
    if (headers.length !== 1 || key.toLowerCase() !== 'authorization' || !match || spec.token !== undefined)
      throw Error('仅支持一个 Bearer 令牌，请核对请求头')
    return { name, transport: 'http', url: spec.url, token: match[1] }
  }
  if (spec.token !== undefined && typeof spec.token !== 'string') throw Error('令牌应为字符串')
  return { name, transport: 'http', url: spec.url, token: spec.token }
}
