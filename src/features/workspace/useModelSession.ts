import { useLayoutEffect, useState } from 'react'
import type { Workspace, ModelProfile } from '../../shared/model'
import { sameEndpoint, type ModelEndpoint } from '../assistant/profiles'
import { workspaceStore as store } from './useWorkspace'

type Config = Workspace['settings']
type Credential = ModelEndpoint & { value: string }
export function credentialFor(config: Config, credential?: Credential) {
  return config.provider !== 'codex' && config.baseUrl && credential && sameEndpoint(config, credential)
    ? credential.value
    : ''
}

export type ApplySettings = (next: Config, key: string, profiles: ModelProfile[]) => void

export function useModelSession(data: Workspace | null) {
  const [credential, remember] = useState<Credential>()
  useLayoutEffect(() => {
    function lock() {
      remember(undefined)
    }
    window.addEventListener('vell-cover', lock)
    return () => window.removeEventListener('vell-cover', lock)
  }, [])
  const apiKey = data ? credentialFor(data.settings, credential) : ''
  const applySettings: ApplySettings = (next, key, profiles) => {
    const { baseUrl, provider, model } = next
    const value = provider !== 'codex' && baseUrl ? key : ''
    store.edit((w) => {
      w.settings = next
      w.modelProfiles = profiles
    })
    remember(value ? { baseUrl, provider, model, value } : undefined)
  }
  return { apiKey, applySettings }
}
