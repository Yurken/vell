import { invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import { paperAt, type Project, type Workspace } from '../../shared/model'
import { localEndpoint } from './shared'

type Folder = { token: string; name: string }
type Permission = { file?: string; items?: number; respond: (allow: boolean) => void }
export type AssistantPreferences = Pick<Workspace, 'settings' | 'autoAllowProjectReads'>
export type ProjectAccess = {
  folder?: Folder
  focus?: { paper: number; page: number }
  history: ReadonlySet<string>
  remember: (id: string) => void
  authorize: (signal: AbortSignal) => Promise<boolean>
}

// Folder bindings and the read preference persist. A manual grant belongs
// only to the current unlocked conversation, model and project scope.
export function useAgentWorkspace(
  project: Project,
  { settings, autoAllowProjectReads = true }: AssistantPreferences,
  limited: boolean,
  notify: (message: string) => void,
) {
  const projectId = project.id
  const [binding, setBinding] = useState<{ projectId: string; folder?: Folder }>()
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  // WorkArea is keyed by project. Persist only an opt-out, never a grant.
  const optOutKey = 'vell-no-project-tools-' + projectId
  const [disabled, setDisabled] = useState(() => {
    try {
      return localStorage.getItem(optOutKey) === '1'
    } catch {
      return true
    }
  })
  const [permission, ask] = useState<Permission>()
  const [history, setHistory] = useState(new Set<string>())
  const consent = useRef(false)
  const revokePending = useRef<(() => void) | undefined>(undefined)
  const folder = binding?.projectId === projectId ? binding.folder : undefined
  const remote = !!settings.baseUrl && !localEndpoint(settings.baseUrl)
  const enabled = settings.tools !== false && !disabled
  const active = enabled && !limited ? paperAt(project) : undefined

  useEffect(() => {
    const ticket = ++generation.current
    setBusy(false)
    if (!isTauri()) return
    setBusy(true)
    void invoke<Folder | null>('assistant_folder', { projectId })
      .then((value) => {
        if (ticket === generation.current) setBinding({ projectId, folder: value ?? undefined })
      })
      .catch(() => {
        if (ticket === generation.current) setBinding({ projectId })
      })
      .finally(() => {
        if (ticket === generation.current) setBusy(false)
      })
  }, [projectId])

  useEffect(() => {
    function reset() {
      consent.current = false
      setHistory(new Set())
      revokePending.current?.()
    }
    reset()
    window.addEventListener('vell-cover', reset)
    return () => window.removeEventListener('vell-cover', reset)
  }, [projectId, project.sessionId, folder?.token, enabled, autoAllowProjectReads])

  // The conversation keeps its project references. A new model needs its own grant.
  useEffect(() => {
    consent.current = false
    revokePending.current?.()
  }, [settings.provider, settings.baseUrl, settings.model, settings.useSavedKey])

  function disable(value: boolean) {
    setDisabled(value)
    try {
      if (value) localStorage.setItem(optOutKey, '1')
      else localStorage.removeItem(optOutKey)
    } catch {
      notify('无法保存工作范围，此设置仅在当前窗口生效。')
    }
  }

  async function changeFolder(remove: boolean) {
    if (busy) return
    if (!isTauri()) return notify('请在 Vell 桌面端关联项目文件夹')
    const ticket = ++generation.current
    setBusy(true)
    try {
      const next = await invoke<Folder | null>(remove ? 'forget_assistant_folder' : 'bind_assistant_folder', {
        projectId,
      })
      if (ticket === generation.current && (remove || next)) {
        setBinding({ projectId, folder: remove ? undefined : (next ?? undefined) })
      }
    } catch {
      if (ticket === generation.current)
        notify(remove ? '未能解除文件夹关联' : '未能关联文件夹，请选择本机目录')
    } finally {
      if (ticket === generation.current) setBusy(false)
    }
  }

  async function authorize(signal: AbortSignal, file?: string, items?: number) {
    if (signal.aborted || document.documentElement.dataset.vellLocked) return false
    // A single-file request never needs to re-enable general access to the project.
    const askForFile = !!file && disabled
    if (!askForFile && (!remote || autoAllowProjectReads || (!file && !items && consent.current))) return true
    return new Promise<boolean>((resolve) => {
      function cancel() {
        respond(false)
      }
      function respond(allowed: boolean) {
        if (revokePending.current !== cancel) return
        revokePending.current = undefined
        signal.removeEventListener('abort', cancel)
        ask(undefined)
        const approved = allowed && !signal.aborted && !document.documentElement.dataset.vellLocked
        if (!file && !items) consent.current = approved
        resolve(approved)
      }
      revokePending.current?.()
      revokePending.current = cancel
      signal.addEventListener('abort', cancel, { once: true })
      ask({ file, items, respond })
    })
  }

  const access: ProjectAccess | undefined =
    enabled && !limited
      ? {
          folder,
          focus: active
            ? { paper: project.papers.findIndex((paper) => paper.id === active.id) + 1, page: active.page }
            : undefined,
          authorize,
          history,
          remember: (id) => setHistory((ids) => (ids.has(id) ? ids : new Set(ids).add(id))),
        }
      : undefined
  return {
    folder,
    access,
    limited,
    enabled,
    busy,
    disable,
    changeFolder,
    permission,
    authorizeFile: authorize,
    authorizeSelection: (signal: AbortSignal, count: number) => authorize(signal, undefined, count),
    remote,
    autoAllowProjectReads,
  }
}

export type AgentWorkspace = ReturnType<typeof useAgentWorkspace>
