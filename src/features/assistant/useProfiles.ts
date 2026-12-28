import { useState } from 'react'
import type { ModelProfile, Workspace } from '../../shared/model'
import {
  cleanSettings,
  commitProfiles,
  initialProfiles,
  sameProfile,
  selectProfile,
  validateSettings,
  type Config,
} from './profiles'

export type SettingsProps = {
  workspace: Workspace
  initial: Config
  apiKey: string
  apply: (settings: Config, key: string, profiles: ModelProfile[]) => void
  onClose: () => void
}

export function useProfiles({ workspace, initial, apiKey, apply, onClose }: SettingsProps) {
  const [settings, set] = useState(() => cleanSettings(initial))
  const [profiles, update] = useState(() => initialProfiles(workspace, apiKey))
  const [key, setSecret] = useState(apiKey)
  const [cleared, setCleared] = useState(false)
  const [pin, setPin] = useState(false)
  const [error, setError] = useState('')
  const current = profiles.find((item) => sameProfile(settings, item))
  const ordered = [...profiles].sort(
    (a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.updated - a.updated,
  )
  function change(next: Config) {
    if (next.provider !== settings.provider || next.baseUrl !== settings.baseUrl) {
      if (key) setCleared(true)
      setSecret('')
    }
    if (
      next.provider !== settings.provider ||
      next.baseUrl !== settings.baseUrl ||
      next.model !== settings.model
    )
      setPin(false)
    setError('')
    set(next)
  }
  function changeKey(value: string) {
    setSecret(value)
    setCleared(false)
    setError('')
  }
  function favorite(item?: ModelProfile) {
    if (!item) setPin(!pin)
    else update(profiles.map((p) => (p.id === item.id ? { ...p, favorite: !p.favorite } : p)))
  }
  function remove(item?: ModelProfile) {
    update(profiles.filter((p) => (item ? p.id !== item.id : p.favorite)))
    setPin(false)
  }
  function save() {
    const next = cleanSettings(settings)
    const secret = key.trim()
    const problem = validateSettings(next, [apiKey, secret])
    if (problem) return setError(problem)
    if (secret && !next.baseUrl) return setError('请先填写服务地址和模型。')
    if (secret.length > 8192 || /\p{Cc}/u.test(secret)) return setError('请检查密钥格式。')
    apply(next, secret, commitProfiles(profiles, initial, next, pin))
    onClose()
  }
  return {
    settings,
    change,
    profiles: ordered,
    choose: (item: ModelProfile) => change(selectProfile(settings, item)),
    current,
    favorite,
    pinned: current?.favorite ?? pin,
    remove,
    key,
    changeKey,
    cleared,
    save,
    error,
  }
}
export type Profiles = ReturnType<typeof useProfiles>
