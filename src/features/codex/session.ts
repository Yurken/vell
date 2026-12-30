import { isTauri } from '@tauri-apps/api/core'
import { useSyncExternalStore } from 'react'
import type { Project } from '../../shared/model'
import { askOnce } from '../actions/approval'
import type { ChatImage, ReservedImage } from '../assistant/useImagePaste'
import type { Thread } from './chat'

type ThreadActions = {
  project: string
  threads: Thread[]
  open: (thread: Thread) => Promise<boolean>
  archive: (thread: Thread) => Promise<boolean>
}
let available: ThreadActions | undefined
export function registerThreads(actions: ThreadActions) {
  available = actions
  return () => {
    if (available === actions) available = undefined
  }
}
export function currentThreads(project: string) {
  return panelState(project).mode === 'codex' && available?.project === project ? available : undefined
}

export type Mode = 'vell' | 'codex'
// Accept only pictures pasted in the approval dialog. There is no access
// here to the clipboard, the draft contents, or a send function.
type ImageTarget = {
  project: string
  mode: Mode
  reserved: ReservedImage[]
  append: (images: ChatImage[]) => void
}
let imageTarget: ImageTarget | undefined
export function registerImageTarget(target: ImageTarget) {
  imageTarget = target
  return () => {
    if (imageTarget === target) imageTarget = undefined
  }
}
export function currentImageTarget(project: string) {
  return imageTarget?.project === project && imageTarget.mode === panelState(project).mode
    ? imageTarget
    : undefined
}
export type ChatPort = {
  project: string
  binding: string
  stop: () => Promise<void>
  selection: () => string
  result: () => string
}
type View = {
  mode: Mode
  port?: ChatPort
  draft?: { prompt: string; origin: string }
  wide?: boolean
}
const key = 'vell-right-assistant'
const standard: View = { mode: 'vell' }
function initial(): View {
  try {
    if (isTauri() && window.localStorage.getItem(key) === 'codex') return { mode: 'codex' }
  } catch {
    // Use the built-in panel if local preferences cannot be read.
  }
  return standard
}
let view = initial()
let owner: { project: string; show: () => void } | undefined
const listeners = new Set<() => void>()
function publish(value: View) {
  view = value
  for (const notify of listeners) notify()
}
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
export function useRightAssistant() {
  return useSyncExternalStore(subscribe, () => view)
}
function clear() {
  available = undefined
  const { mode, port } = view
  publish({ mode })
  void port?.stop().catch(() => {})
}

// Local preference only. Neither an imported project nor an external caller can
// run a turn or answer approvals. A live chat belongs to one mounted project.
export function ownPanel(project: string, show: () => void) {
  const next = { project, show }
  owner = next
  window.addEventListener('vell-cover', clear)
  window.addEventListener('pagehide', clear)
  return () => {
    window.removeEventListener('vell-cover', clear)
    window.removeEventListener('pagehide', clear)
    if (owner === next) {
      owner = undefined
      clear()
    }
  }
}
export function panelState(project: string) {
  if (!isTauri() || owner?.project !== project || document.documentElement.dataset.vellLocked)
    throw Error('请先在 Vell 桌面端打开并解锁当前项目。')
  return view
}
export function attach(port: ChatPort) {
  const active = panelState(port.project)
  if (active.mode !== 'codex' || active.port) throw Error('请先结束当前 Codex 会话。')
  publish({ ...active, port })
}
export function detach(port: ChatPort) {
  if (view.port === port) publish({ ...view, port: undefined })
}
export function resizePanel() {
  publish({ ...view, wide: !view.wide })
}
export function clearDraft() {
  publish({ ...view, draft: undefined })
}

export async function switchPanel(project: string, mode: Mode, draft?: View['draft']) {
  const active = panelState(project)
  if (draft && active.draft) throw Error('右栏已有待处理的 Codex 草稿。')
  if (mode === 'vell' && active.port) {
    await active.port.stop()
    const current = panelState(project)
    if (current.port && current.port !== active.port) throw Error('Codex 会话已变化。')
  }
  try {
    window.localStorage.setItem(key, mode)
  } catch {
    throw Error('无法保存右栏设置，请检查本机存储权限。')
  }
  publish(mode === 'vell' ? standard : { ...view, mode, draft: draft ?? view.draft })
  owner?.show()
}

export const stopWarning = '将结束当前 Codex 会话并中断正在进行的任务。已经写入的文件和 Git 更改会保留。'
export async function confirmPanel(p: Project, next: Mode | 'stop') {
  const { port, draft } = panelState(p.id)
  if (next !== 'codex' && (port || (next === 'vell' && draft))) {
    const approved = await askOnce(
      {
        origin: '右栏助手',
        projectId: p.id,
        project: p.name,
        title: next === 'stop' ? '结束 Codex 会话' : '切换回 Vell',
        description:
          (port ? stopWarning : '') + (next === 'vell' && draft ? '未处理的 Codex 交接草稿将清除。' : ''),
        fields: [],
        destructive: true,
        button: next === 'stop' ? '结束会话' : '确认切换',
      },
      new AbortController().signal,
    )
    if (!approved) return
    if (panelState(p.id).port !== port || view.draft !== draft) throw Error('会话已变化，请重新核对。')
  }
  if (next === 'stop') await port?.stop()
  else await switchPanel(p.id, next)
}
