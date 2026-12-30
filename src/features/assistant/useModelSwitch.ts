import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { currentProject, type ModelProfile, type Workspace } from '../../shared/model'
import type { ApplySettings } from '../workspace/useModelSession'
import { workspaceStore } from '../workspace/useWorkspace'
import { localEndpoint } from './shared'
import {
  cleanSettings,
  commitProfiles,
  initialProfiles,
  orderedProfiles,
  sameEndpoint,
  sameProfile,
  selectProfile,
  validateSettings,
} from './profiles'

type Scheduled = {
  project: string
  session: string
  task: string
  target: ModelProfile
  tool?: { shared?: () => boolean }
}

export function useModelSwitch(
  workspace: Workspace,
  apiKey: string,
  apply: ApplySettings,
  configure: () => void,
  notify: (message: string) => void,
) {
  const { settings, modelProfiles } = workspace
  const project = currentProject(workspace)
  const running = project.messages.find((m) => m.busy)
  const [pending, schedule] = useState<Scheduled>()
  const profiles = useMemo(
    () => orderedProfiles(initialProfiles({ settings, modelProfiles }, apiKey)),
    [settings, modelProfiles, apiKey],
  )
  // A connection can have several saved variants with different restrictions.
  const options = useMemo(
    () => profiles.filter((p, i) => profiles.findIndex((q) => sameEndpoint(p, q)) === i),
    [profiles],
  )
  const current = options.find((p) => sameEndpoint(p, settings))
  const requiresConsent = (p: ModelProfile) => settings.offline && !localEndpoint(p.baseUrl)
  function choose(target: ModelProfile, consent = false, tool?: Scheduled['tool']) {
    const { data, status } = workspaceStore.get()
    const profile = options.find((p) => p.id === target.id && sameProfile(p, target))
    if (!profile || profile === current || data !== workspace || document.documentElement.dataset.vellLocked)
      throw Error('工作区或模型已变化，请重新选择。')
    if (status === 'error' || status === 'conflict') throw Error('请先处理工作区保存问题。')
    if (requiresConsent(profile) && !consent) throw Error('请先确认关闭「仅连接本机模型」。')
    const next = cleanSettings(
      selectProfile(requiresConsent(profile) ? { ...settings, offline: false } : settings, profile),
    )
    const problem = validateSettings(next, [apiKey])
    if (problem) throw Error(problem)
    if (running) {
      // A complete tool loop uses one route. Only the next turn sees this selection.
      schedule({ project: project.id, session: project.sessionId, task: running.id, target, tool })
      return { status: 'scheduled', message: '当前任务正常结束后切换，下次执行时生效。' }
    }
    apply(next, '', commitProfiles(profiles, settings, next, false))
    return { status: 'switched', message: '已切换模型，可继续当前会话。' }
  }
  const cancel = useCallback(() => schedule(undefined), [])
  useEffect(() => {
    window.addEventListener('vell-cover', cancel)
    return () => window.removeEventListener('vell-cover', cancel)
  }, [cancel])
  useLayoutEffect(() => {
    if (!pending) return
    const task =
      project.id === pending.project && project.sessionId === pending.session
        ? project.messages.find((m) => m.id === pending.task)
        : undefined
    if (task?.busy) return
    cancel()
    if (!task || running || (pending.tool && task.error)) return
    if (pending.tool?.shared && !pending.tool.shared()) return notify('共享已停止，已取消切换模型。')
    try {
      const result = choose(pending.target, true)
      if (pending.tool) notify(result.message)
    } catch (error) {
      notify((error as Error).message)
    }
  })
  return {
    settings,
    options,
    current,
    running,
    next: pending?.target,
    cancel,
    choose,
    requiresConsent,
    configure,
    notify,
  }
}

export type ModelSwitch = ReturnType<typeof useModelSwitch>
