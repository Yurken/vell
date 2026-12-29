import { useLayoutEffect, useRef, useState } from 'react'
import type { ModelProfile, Workspace } from '../../shared/model'
import type { ApplySettings } from '../workspace/useModelSession'
import { useCodexStatus } from './useCodexStatus'
import { hasSystemKey, setSystemKey, type KeyMode } from './credentials'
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
  apply: ApplySettings
  onClose: () => void
}

export function useProfiles({ workspace, initial, apiKey, apply, onClose }: SettingsProps) {
  const [settings, set] = useState(() => cleanSettings(initial))
  const [profiles, update] = useState(() => initialProfiles(workspace, apiKey))
  const [key, setSecret] = useState(initial.provider === 'codex' ? '' : apiKey)
  const isCodex = settings.provider === 'codex'
  const codex = useCodexStatus(isCodex && !settings.offline)
  const canSave = !isCodex || codex.ready
  const [mode, setMode] = useState<KeyMode>(() => (hasSystemKey(initial) ? 'use' : 'session'))
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useLayoutEffect(() => {
    alive.current = true
    window.addEventListener('vell-cover', onClose)
    return () => {
      alive.current = false
      window.removeEventListener('vell-cover', onClose)
    }
  }, [onClose])
  const [cleared, setCleared] = useState(false)
  const [pin, setPin] = useState(false)
  const [error, setError] = useState('')
  const current = profiles.find((item) => sameProfile(settings, item))
  const ordered = [...profiles].sort(
    (a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.updated - a.updated,
  )
  function change(next: Config) {
    if (next.provider !== settings.provider || next.baseUrl !== settings.baseUrl) {
      if (key || mode === 'use') setCleared(true)
      setSecret('')
    }
    if (
      next.provider !== settings.provider ||
      next.baseUrl !== settings.baseUrl ||
      next.model !== settings.model
    ) {
      setMode('session')
      setPin(false)
    }
    setError('')
    set(next)
  }
  function changeKey(value: string) {
    setMode('session')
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
  function chooseMode(next: KeyMode) {
    setError('')
    setCleared(false)
    setMode(next)
  }
  async function save() {
    if (busy || !canSave) return
    const next = cleanSettings(settings)
    const secret = isCodex ? '' : key.trim()
    const problem = validateSettings(next, [apiKey, secret])
    if (problem) return setError(problem)
    if (secret && !next.baseUrl) return setError('请先填写服务地址和模型。')
    if (secret.length > 8192 || /\p{Cc}/u.test(secret)) return setError('请检查密钥格式。')
    if (mode !== 'session' && (!next.baseUrl || !next.model)) return setError('请先填写服务地址和模型。')
    if (mode === 'store' && (!secret || new TextEncoder().encode(secret).length > 2560))
      return setError('系统密钥不能为空，最多 2560 字节。')
    const sameGrant = hasSystemKey(next)
    const changed = mode === 'use' ? !sameGrant : mode !== 'session' || hasSystemKey(initial)
    setBusy(true)
    try {
      await setSystemKey(mode, next, secret)
    } catch (problem) {
      if (alive.current) {
        setError(problem instanceof Error ? problem.message : '系统密钥未能保存。')
        setBusy(false)
      }
      return
    }
    if (!alive.current || document.documentElement.dataset.vellLocked === 'true') return
    apply(next, mode === 'session' ? secret : '', commitProfiles(profiles, initial, next, pin), changed)
    onClose()
  }
  return {
    settings,
    codex,
    canSave,
    change,
    profiles: ordered,
    choose: (item: ModelProfile) => change(selectProfile(settings, item)),
    current,
    favorite,
    pinned: current?.favorite ?? pin,
    remove,
    key,
    mode,
    chooseMode,
    busy,
    changeKey,
    cleared,
    save,
    error,
  }
}
export type Profiles = ReturnType<typeof useProfiles>
