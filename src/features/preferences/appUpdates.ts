import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { useSyncExternalStore } from 'react'
import type { WorkspaceStore } from '../workspace/store'

export type UpdateInfo = {
  currentVersion: string
  latestVersion: string
  status: 'available' | 'current' | 'ahead'
  releaseUrl: string
  downloadUrl: string | null
  notes: string
  canInstall: boolean
  fullBytes: number | null
  deltaBytes: number | null
}

type Transfer = { percent: number; delta: boolean }
type State = {
  phase: 'idle' | 'checking' | 'downloading' | 'cancelling' | 'ready' | 'installing'
  release?: UpdateInfo
  transfer?: Transfer
  error?: string
}

// Shared by Settings, the sidebar and both tool callers. Closing Settings or
// switching projects leaves a verified download available for later installation.
let state: State = { phase: 'idle' }
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function publish(next: State) {
  state = next
  listeners.forEach((listener) => listener())
}
export const useAppUpdates = () => useSyncExternalStore(subscribe, () => state)
export const installingUpdate = () => state.phase === 'installing'
export const useAvailableVersion = () =>
  useSyncExternalStore(subscribe, () =>
    state.release?.status === 'available' ? state.release.latestVersion : undefined,
  )

const startupKey = 'vell-check-updates-on-start'
export function startupUpdates() {
  try {
    return localStorage.getItem(startupKey) === '1'
  } catch {
    return false
  }
}
export function setStartupUpdates(value: boolean) {
  localStorage.setItem(startupKey, value ? '1' : '0')
}
let started = false
export function checkAtStartup() {
  if (!isTauri() || started || document.documentElement.dataset.vellLocked) return
  started = true
  if (startupUpdates()) void checkAppUpdate().catch(() => {})
}

const failure = (error: unknown, fallback: string) => typeof error === 'string' ? error : fallback
let pending: Promise<UpdateInfo> | undefined
export async function checkAppUpdate() {
  if (!isTauri()) throw Error('请在 Vell 桌面版检查更新。')
  if (pending) return pending
  if (state.phase !== 'idle' && state.release) return state.release
  publish({ phase: 'checking' })
  pending = invoke<UpdateInfo>('check_app_update')
    .then((release) => {
      publish({ phase: 'idle', release })
      return release
    })
    .catch((error) => {
      const message = failure(error, '检查更新失败，请稍后重试。')
      publish({ phase: 'idle', error: message })
      throw Error(message)
    })
    .finally(() => {
      pending = undefined
    })
  return pending
}

export async function downloadUpdate() {
  const { release } = state
  if (state.phase !== 'idle' || !release?.canInstall || release.status !== 'available') return
  publish({ phase: 'downloading', release })
  try {
    const progress = new Channel<Transfer>((transfer) => {
      if (state.phase === 'downloading' && state.release === release) publish({ ...state, transfer })
    })
    const ready = await invoke<boolean>('download_app_update', { version: release.latestVersion, progress })
    publish({ phase: ready ? 'ready' : 'idle', release })
  } catch (error) {
    publish({ phase: 'idle', release, error: failure(error, '更新下载失败，请重试。') })
  }
}

export async function cancelUpdate() {
  if (state.phase !== 'downloading' && state.phase !== 'ready') return
  const before = state
  const discard = before.phase === 'ready'
  const cancelling: State = { phase: 'cancelling', release: before.release }
  publish(cancelling)
  try {
    await invoke('cancel_app_update', { discard })
    if (discard) publish({ phase: 'idle', release: before.release })
  } catch {
    if (state === cancelling) publish({ ...before, error: '取消更新失败，请重试。' })
  }
}

export async function installUpdate(store: WorkspaceStore, busy: boolean) {
  const { release } = state
  if (state.phase !== 'ready' || !release) return
  const blocked = () =>
    busy ||
    document.documentElement.dataset.vellLocked ||
    store.get().data?.projects.some((project) => project.messages.some((m) => m.busy))
  if (blocked() || !window.dispatchEvent(new Event('vell-request-close', { cancelable: true }))) {
    publish({ ...state, error: '请先结束正在运行的任务并处理未保存的内容。' })
    return
  }
  publish({ phase: 'installing', release })
  if (!(await store.flush()) || blocked() || store.get().status !== 'ready' || store.dirty()) {
    publish({ phase: 'ready', release, error: '请确认任务已结束、工作区已解锁且更改已保存，再安装更新。' })
    return
  }
  try {
    await invoke('install_app_update', { version: release.latestVersion })
  } catch (error) {
    publish({ phase: 'idle', release, error: failure(error, '安装失败，请重试或手动下载。') })
  }
}
