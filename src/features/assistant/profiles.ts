import { uid, type ModelProfile, type Workspace, type Message } from '../../shared/model'
import { localEndpoint, usageStatus, summarizeUsage } from './shared'

export type Config = Workspace['settings']
export const providers: Record<Config['provider'], string> = {
  openai: 'Chat Completions',
  anthropic: 'Anthropic Messages',
  responses: 'Responses',
}

// Never persist a credential, even as an extra property of a profile.
export function cleanSettings(config: Config): Config {
  const { provider, model, baseUrl, offline, tools, allowSearch } = config
  return { provider, baseUrl: baseUrl.trim(), model: model.trim(), offline, tools, allowSearch }
}

export function validateSettings(config: Config, credentials: string[] = []) {
  const { baseUrl, model, offline } = cleanSettings(config)
  if (!baseUrl && !model) return
  if (!baseUrl || !model) return '请同时填写服务地址和模型，或清空两项断开连接。'
  if (model.length > 256 || /\p{Cc}/u.test(model)) return '请检查模型名称，最多 256 个字符。'
  try {
    const url = new URL(baseUrl)
    const local = localEndpoint(baseUrl)
    if (
      baseUrl.length > 2048 ||
      /[\s\\?#]/u.test(baseUrl) ||
      url.username ||
      url.password ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && local))
    )
      throw Error()
    if (offline && !local) return '仅本机模式下，请填写本机地址。'
    const path = decodeURIComponent(url.pathname)
    if (
      credentials.some(
        (secret) =>
          secret &&
          (secret === model ||
            path.split('/').includes(secret) ||
            (secret.length >= 6 &&
              (model.includes(secret) || baseUrl.includes(secret) || path.includes(secret)))),
      )
    )
      return '请勿将密钥写入地址或模型名称。'
  } catch {
    return '请使用 HTTPS 或本机地址，不要在地址中填写凭据或参数。'
  }
}

export function sameProfile(a: Config, b: Config) {
  return (
    a.baseUrl.trim() === b.baseUrl.trim() &&
    a.provider === b.provider &&
    a.model.trim() === b.model.trim() &&
    a.offline === b.offline &&
    (a.tools !== false) === (b.tools !== false)
  )
}

export function selectProfile(current: Config, profile: ModelProfile): Config {
  return {
    provider: profile.provider,
    model: profile.model,
    baseUrl: profile.baseUrl,
    offline: current.offline || profile.offline,
    tools: current.tools !== false && profile.tools,
    allowSearch: current.allowSearch,
  }
}

function profileOf(config: Config, id: string, updated: number, favorite = false): ModelProfile {
  const { provider, baseUrl, model, tools, offline } = cleanSettings(config)
  return { id, provider, baseUrl, model, offline, tools: tools !== false, updated, favorite }
}

export function initialProfiles(workspace: Workspace, secret: string) {
  const { modelProfiles, settings } = workspace
  if (!modelProfiles) {
    return settings.baseUrl && settings.model && !validateSettings(settings, [secret])
      ? [profileOf(settings, uid(), 0)]
      : []
  }
  if (!Array.isArray(modelProfiles)) return []
  const seen = new Set<string>()
  return modelProfiles.flatMap((item) => {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id ||
      seen.has(item.id) ||
      !Object.hasOwn(providers, item.provider) ||
      typeof item.baseUrl !== 'string' ||
      typeof item.model !== 'string' ||
      !item.baseUrl.trim() ||
      !item.model.trim() ||
      typeof item.offline !== 'boolean' ||
      typeof item.tools !== 'boolean' ||
      validateSettings(item, [secret])
    )
      return []
    seen.add(item.id)
    const time = Number.isSafeInteger(item.updated) && item.updated >= 0 ? item.updated : 0
    return [profileOf(item, item.id, time, item.favorite === true)]
  })
}

export function commitProfiles(profiles: ModelProfile[], initial: Config, next: Config, pin: boolean) {
  const existing = profiles.find((item) => sameProfile(next, item))
  if (!next.baseUrl || !next.model || (sameProfile(initial, next) && !pin)) return profiles
  const current = profileOf(next, existing?.id ?? uid(), Date.now(), existing?.favorite ?? pin)
  return [current, ...profiles.filter((item) => !sameProfile(item, current))]
}

function report(messages: Message[]) {
  const missing = messages.filter((m) => usageStatus(m.usage) === 'missing').length
  const partial = messages.filter((m) => usageStatus(m.usage) === 'partial').length
  return { rounds: messages.length, missing, partial, usage: summarizeUsage(messages) }
}

export function modelUsage(workspace: Workspace, projectId: string | undefined, days: number, now: Date) {
  const all = workspace.projects
    .flatMap((p) => (!projectId || p.id === projectId ? p.messages : []))
    .filter((m) => !m.busy && (m.model || m.usage || m.answer || m.error || m.proposal))
  const since = new Date(now)
  since.setDate(now.getDate() - days + 1)
  since.setHours(0, 0, 0, 0)
  const messages = days
    ? all.filter((m) => m.created !== undefined && m.created >= since.getTime() && m.created <= now.getTime())
    : all
  const groups = new Map<string, Message[]>()
  for (const m of messages) {
    const key = JSON.stringify([m.provider, m.model])
    const items = groups.get(key)
    if (items) items.push(m)
    else groups.set(key, [m])
  }
  const models = [...groups]
    .map(([key, items]) => {
      const { provider, model } = items[0]
      return {
        key,
        model: model || '模型未记录',
        provider: provider && Object.hasOwn(providers, provider) ? providers[provider] : '接口未记录',
        ...report(items),
      }
    })
    .sort((a, b) => b.rounds - a.rounds || a.model.localeCompare(b.model))
  return {
    total: report(messages),
    models,
    undated: days ? all.filter((m) => m.created === undefined).length : 0,
  }
}
