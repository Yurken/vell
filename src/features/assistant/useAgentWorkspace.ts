import { invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { paperAt, type Project, type Workspace } from '../../shared/model'
import { staleReads, type HistoryGrant, type HistoryRecords } from './historySources'
import { permittedHistory, reviewMemories } from './memories'
import { localEndpoint } from './shared'

type Folder = { token: string; name: string }
type Permission = { file?: string; items?: number; respond: (allow: boolean) => void }
export type AssistantPreferences = Pick<Workspace, 'settings' | 'autoAllowProjectReads'>
export type ProjectAccess = {
  folder?: Folder
  focus?: { paper: number; page: number }
  history: ReadonlySet<string>
  scopedHistory: boolean
  historyCurrent: (project: Project) => boolean
  remember: (id: string, scoped: boolean, records: HistoryRecords) => void
  authorize: (signal: AbortSignal) => Promise<boolean>
}

export function useMemoryReview({ notes, runs, assistantMemories, view }: Project, shown = true) {
  return useMemo(
    () => reviewMemories({ notes, runs, assistantMemories: shown ? assistantMemories : undefined, view }),
    [assistantMemories, notes, runs, view, shown],
  )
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
  const [granted, setHistory] = useState(new Map<string, HistoryGrant>())
  const { sessionId, view, messages, assistantMemories, notes, runs, papers, codeSnapshots } = project
  const { drafts, plans, submissions, removedPapers, mindMaps, plots, topics, candidates, venues } = project
  const { name, question, savedSearches } = project
  const { pending } = useMemoryReview(project)
  const stale = useMemo(
    () => staleReads(
      {
        id: projectId, name, question, savedSearches, notes, runs, papers, codeSnapshots,
        drafts, plans, submissions, removedPapers, mindMaps, plots, topics, candidates, venues,
      },
      granted,
    ),
    [
      projectId, name, question, savedSearches, notes, runs, papers, codeSnapshots,
      drafts, plans, submissions, removedPapers, mindMaps, plots, topics, candidates, venues, granted,
    ],
  )
  const { history, scoped, remember } = useMemo(
    () => permittedHistory(
      { sessionId, view, messages, assistantMemories, notes, runs },
      new Map([...granted].map(([id, grant]) => [id, grant.scope])),
      stale,
      pending,
    ),
    [sessionId, view, messages, assistantMemories, notes, runs, granted, stale, pending],
  )
  const consent = useRef(false)
  const revokePending = useRef<(() => void) | undefined>(undefined)
  const folder = binding?.projectId === projectId ? binding.folder : undefined
  const remote = !!settings.baseUrl && !localEndpoint(settings.baseUrl)
  const enabled = settings.tools !== false && !disabled
  const active = enabled ? paperAt(project) : undefined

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
      setHistory(new Map())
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

  // A pending picker edit can differ from the committed scope. Its preview has no authority.
  const preview = enabled
    ? {
        folder,
        focus: active
          ? { paper: project.papers.findIndex((paper) => paper.id === active.id) + 1, page: active.page }
          : undefined,
        history,
      }
    : undefined
  const access: ProjectAccess | undefined =
    preview && !limited
      ? {
          ...preview,
          authorize,
          scopedHistory: scoped,
          historyCurrent: (live) => {
            for (const id of staleReads(live, granted)) if (history.has(id)) return false
            return true
          },
          remember: (id, local, records) => setHistory((prev) => {
            if (prev !== granted) return prev
            const next = new Map<string, HistoryGrant>()
            for (const [turn, scope] of remember(id, local))
              next.set(turn, turn === id ? { scope, records } : prev.get(turn)!)
            return next
          }),
        }
      : undefined
  return {
    pendingMemories: pending.size,
    folder,
    preview,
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
