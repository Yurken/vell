import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ModelProfile, Workspace } from '../../shared/model'
import type { ApplySettings } from '../workspace/useModelSession'
import { useCodexStatus } from './useCodexStatus'
import { desktopKeys, localCredential } from './credentials'
import {
  cleanSettings,
  commitProfiles,
  initialProfiles,
  orderedProfiles,
  sameEndpoint,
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
  const [removed, setRemoved] = useState<ModelProfile[]>([])
  const [draft, setDraft] = useState<string | undefined>(apiKey || undefined)
  const [stored, setStored] = useState<{ value: string; error?: string }>()
  const endpoint = cleanSettings(settings)
  const { provider, baseUrl, model, useSavedKey } = endpoint
  const isCodex = provider === 'codex'
  const codex = useCodexStatus(isCodex && !settings.offline)
  const known = sameEndpoint(endpoint, initial) || profiles.some((item) => sameEndpoint(endpoint, item))
  const loadKey = desktopKeys && !isCodex && !!baseUrl && !!model && known && useSavedKey !== false
  const key = draft ?? stored?.value ?? ''
  const loading = loadKey && !stored && draft === undefined
  const loadError = draft === undefined ? stored?.error : undefined
  const canSave = isCodex ? codex.ready : !loading && !loadError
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
  useEffect(() => {
    if (!loadKey) return
    let current = true
    void localCredential('load', { provider, baseUrl, model }, undefined, useSavedKey === undefined)
      .then((value) => {
        if (!current) return
        const error = useSavedKey && !value ? '本机密钥不存在，请重新填写并保存。' : undefined
        setStored({ value: value ?? '', error })
      })
      .catch((problem: Error) => {
        if (current) setStored({ value: '', error: problem.message })
      })
    return () => {
      current = false
    }
  }, [loadKey, provider, baseUrl, model, useSavedKey])
  const [pin, setPin] = useState(false)
  const [error, setError] = useState('')
  const current = profiles.find((item) => sameProfile(settings, item))
  function change(next: Config) {
    const target = cleanSettings(next)
    if (!sameEndpoint(target, endpoint)) {
      const saved = sameEndpoint(target, initial)
        ? initial
        : profiles.find((item) => sameEndpoint(item, target))
      next = { ...next, contextWindow: saved?.contextWindow, useSavedKey: saved?.useSavedKey }
      setStored(undefined)
      setDraft(undefined)
      setPin(false)
    }
    setError('')
    set(next)
  }
  function changeKey(value: string) {
    setDraft(value)
    setError('')
  }
  function favorite(item?: ModelProfile) {
    if (!item) setPin(!pin)
    else update(profiles.map((p) => (p.id === item.id ? { ...p, favorite: !p.favorite } : p)))
  }
  function remove(item?: ModelProfile) {
    const matches = (p: ModelProfile) => (item ? p.id === item.id : !p.favorite)
    setRemoved([...removed, ...profiles.filter(matches)])
    update(profiles.filter((p) => !matches(p)))
    setPin(false)
  }
  function undoRemoval() {
    update([...profiles, ...removed])
    setRemoved([])
  }
  async function save() {
    if (busy || !canSave) return
    const next = cleanSettings(settings)
    const secret = isCodex ? '' : key.trim()
    const problem = validateSettings(next, [apiKey, stored?.value ?? '', secret])
    if (problem) return setError(problem)
    if (secret && !next.baseUrl) return setError('请先填写服务地址和模型。')
    if (new TextEncoder().encode(secret).length > 8192 || /\p{Cc}/u.test(secret))
      return setError('请检查密钥格式。')
    const changed =
      desktopKeys &&
      !isCodex &&
      draft !== undefined &&
      (secret !== (stored?.value ?? '') || (loadKey && (!stored || !!stored.error)))
    setBusy(true)
    try {
      if (desktopKeys && !isCodex && next.baseUrl) {
        if (changed) await localCredential(secret ? 'store' : 'delete', next, secret)
        next.useSavedKey = !!secret
      }
    } catch (problem) {
      if (alive.current) {
        setError(problem instanceof Error ? problem.message : '本机密钥未能保存。')
        setBusy(false)
      }
      return
    }
    if (!alive.current || document.documentElement.dataset.vellLocked === 'true') return
    apply(next, desktopKeys ? '' : secret, commitProfiles(profiles, initial, next, pin))
    onClose()
  }
  return {
    settings,
    codex,
    canSave,
    change,
    profiles: orderedProfiles(profiles),
    choose: (item: ModelProfile) => change(selectProfile(settings, item)),
    current,
    favorite,
    pinned: current?.favorite ?? pin,
    remove,
    removedCount: removed.length,
    undoRemoval,
    key,
    loading,
    busy,
    changeKey,
    save,
    error: error || loadError,
  }
}
export type Profiles = ReturnType<typeof useProfiles>
