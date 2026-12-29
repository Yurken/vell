import { useEffect, useState } from 'react'
import { uid, type Workspace, type ModelProfile } from '../../shared/model'
import { clearSystemKey } from '../assistant/credentials'
import { workspaceStore as store } from './useWorkspace'

type Config = Workspace['settings']
type Credential = Pick<Config, 'provider' | 'baseUrl'> & { value: string }
export function credentialFor(config: Config, credential?: Credential) {
  return config.provider !== 'codex' &&
    config.baseUrl &&
    config.baseUrl === credential?.baseUrl &&
    config.provider === credential.provider
    ? credential.value
    : ''
}

function sameSession(a: Config, b: Config) {
  return (
    a.provider === b.provider &&
    a.baseUrl === b.baseUrl &&
    a.model === b.model &&
    a.offline === b.offline &&
    a.tools === b.tools
  )
}

export type ApplySettings = (
  next: Config,
  key: string,
  profiles: ModelProfile[],
  credentialChanged?: boolean,
) => void

export function useModelSession(data: Workspace | null) {
  const [credential, remember] = useState<Credential>()
  useEffect(() => {
    function lock() {
      clearSystemKey()
      remember(undefined)
    }
    window.addEventListener('vell-cover', lock)
    return () => window.removeEventListener('vell-cover', lock)
  }, [])
  const apiKey = data ? credentialFor(data.settings, credential) : ''
  const applySettings: ApplySettings = (next, key, profiles, credentialChanged) => {
    const { baseUrl, provider } = next
    const value = provider !== 'codex' && baseUrl ? key : ''
    store.edit((w) => {
      if (credentialChanged || value !== apiKey || !sameSession(w.settings, next))
        for (const project of w.projects) project.sessionId = uid()
      w.settings = next
      w.modelProfiles = profiles
    })
    remember(value ? { baseUrl, provider, value } : undefined)
  }
  return { apiKey, applySettings }
}
