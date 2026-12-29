import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Config, ModelEndpoint } from './profiles'

export const desktopKeys = isTauri()
export class CredentialError extends Error {}

let ready = Promise.resolve()
export function syncCredentialLock(update: Promise<void>) {
  ready = update
  void update.catch(() => {})
}

async function requireUnlocked() {
  const current = ready
  try {
    await current
  } catch {
    throw new CredentialError('无法确认工作区解锁状态，请重新打开 Vell。')
  }
  if (
    ready !== current ||
    (typeof document !== 'undefined' && document.documentElement.dataset.vellLocked === 'true')
  )
    throw new CredentialError('请先解锁工作区。')
}

// Only the settings dialog loads the editable value. Model calls resolve it in Rust.
export async function localCredential(
  action: 'load' | 'store' | 'delete',
  { provider, baseUrl, model }: ModelEndpoint,
  secret?: string,
  legacy = false,
) {
  if (!desktopKeys || provider === 'codex') throw new CredentialError('此配置不使用本机密钥。')
  await requireUnlocked()
  try {
    return await invoke<string | null>('model_credential', {
      action,
      endpoint: { provider, baseUrl, model, legacy },
      ...(action === 'store' ? { secret } : {}),
    })
  } catch (problem) {
    // IPC diagnostics can include serialized arguments.
    throw new CredentialError(
      typeof problem === 'string' && /^(本机|旧版)密钥[\u4e00-\u9fff。，]+$/.test(problem)
        ? problem
        : '本机密钥操作未完成，请检查本机存储权限。',
    )
  }
}

export async function credentialRequest(settings: Config, apiKey: string) {
  await requireUnlocked()
  if (settings.provider === 'codex') return { apiKey: '' }
  if (!desktopKeys) return { apiKey }
  if (settings.useSavedKey === false) return { apiKey: '' }
  return { apiKey: '', localKey: settings.useSavedKey ? 'saved' : 'legacy' }
}
