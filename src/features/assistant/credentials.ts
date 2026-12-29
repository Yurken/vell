import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Config } from './profiles'

export type KeyMode = 'session' | 'store' | 'use' | 'delete'
type Grant = Pick<Config, 'baseUrl' | 'provider' | 'model'> & { token: string }

let active: Grant | undefined
let generation = 0

function covered() {
  return typeof document !== 'undefined' && document.documentElement.dataset.vellLocked === 'true'
}

export function hasSystemKey({ provider, baseUrl, model }: Config) {
  return (
    provider !== 'codex' &&
    !!active &&
    !covered() &&
    active.provider === provider &&
    active.baseUrl === baseUrl &&
    active.model === model
  )
}

// Only the native process resolves this opaque, per-session grant.
export function credentialRequest(settings: Config, apiKey: string) {
  if (covered()) throw Error('请先解锁工作区。')
  if (settings.provider === 'codex') return { apiKey: '' }
  if (!apiKey && hasSystemKey(settings)) return { apiKey: '', credentialToken: active!.token }
  return { apiKey }
}

export function clearSystemKey() {
  generation++
  if (!active) return
  active = undefined
  void invoke('model_credential', { action: 'revoke' }).catch(() => {})
}

export async function setSystemKey(mode: KeyMode, config: Config, key: string) {
  if (covered()) throw Error('请先解锁工作区。')
  if (mode === 'session') {
    clearSystemKey()
    return
  }
  if (config.provider === 'codex') throw Error('请在 Codex CLI 中管理登录。')
  if (!isTauri()) throw Error('请使用桌面版管理系统密钥。')
  if (mode === 'use' && hasSystemKey(config)) return
  const { baseUrl, provider, model } = config
  const endpoint = { provider, baseUrl, model }
  const ticket = ++generation
  let token: string | null
  try {
    token = await invoke<string | null>('model_credential', {
      action: mode,
      endpoint,
      ...(mode === 'store' ? { secret: key } : {}),
    })
  } catch (problem) {
    // Never display a bridge failure that may embed serialized arguments.
    throw Error(
      typeof problem === 'string' && /^系统密钥[\u4e00-\u9fff。，]+$/.test(problem)
        ? problem
        : '系统密钥操作未完成，请检查系统权限。',
    )
  }
  if (ticket !== generation || covered()) throw Error('本次授权已结束，请重新设置。')
  if (mode !== 'delete' && !token) throw Error('系统密钥未授权，请重试。')
  active = mode === 'delete' ? undefined : { ...endpoint, token: token! }
}
