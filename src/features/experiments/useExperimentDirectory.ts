import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { clearRepository } from '../git/repository'
import type { WorkspaceStore } from '../workspace/store'

type Binding = { name: string; binding: string; automatic: boolean }
export type LocalDirectory = Binding & { projectId: string }
export const DirectoryStore = createContext<WorkspaceStore | undefined>(undefined)

export async function projectDirectory(store: WorkspaceStore, projectId: string, guard: () => void) {
  function check() {
    guard()
    if (store.get().data?.active !== projectId || document.documentElement.dataset.vellLocked)
      throw Error('请先打开并解锁当前项目。')
  }
  check()
  // The first project and a recent project switch can still be in memory.
  if (!(await store.persistProject())) throw Error('无法保存当前项目，请先检查项目目录。')
  check()
  const dir = await invoke<Binding | null>('experiment_directory', { projectId, prepareProject: true })
  check()
  return dir
}

// The experiment page, Git and Codex can be visible at the same time.
const listeners = new Set<(project: string, next?: LocalDirectory) => void>()
function publish(project: string, next?: Binding) {
  for (const listener of listeners) listener(project, next && { ...next, projectId: project })
}

// The host owns the path and its authorization. Neither is a Project field.
export function useExperimentDirectory(projectId: string) {
  const store = useContext(DirectoryStore)
  const [directory, setDirectory] = useState<LocalDirectory>()
  const [desktop] = useState(isTauri)
  const [busy, setBusy] = useState(desktop)
  const [error, setError] = useState('')
  const generation = useRef(0)
  function invalidate() {
    generation.current++
  }
  useEffect(() => {
    if (!desktop) return
    const id = ++generation.current
    const sync = (project: string, next?: LocalDirectory) => {
      if (project !== projectId) return
      invalidate()
      setDirectory(next)
      setBusy(false)
      setError('')
    }
    listeners.add(sync)
    const request = store
      ? projectDirectory(store, projectId, () => {
          if (generation.current !== id) throw Error('目录关联已更新。')
        })
      : invoke<Binding | null>('experiment_directory', { projectId })
    void request
      .then((dir) => {
        if (generation.current === id) setDirectory(dir ? { ...dir, projectId } : undefined)
      })
      .catch((e) => {
        if (generation.current === id) setError(e instanceof Error ? e.message : '无法准备本项目的代码目录。')
      })
      .finally(() => {
        if (generation.current === id) setBusy(false)
      })
    return () => {
      listeners.delete(sync)
      invalidate()
    }
  }, [projectId, desktop, store])

  async function perform(action: 'bind' | 'forget' | 'files' | 'terminal') {
    if (busy || !desktop) return
    const id = ++generation.current
    setBusy(true)
    setError('')
    try {
      if (action === 'bind') {
        const dir = await invoke<Binding | null>('bind_experiment_directory', {
          projectId,
          previous: directory?.binding ?? null,
        })
        if (dir && directory) clearRepository(directory.binding)
        if (dir) publish(projectId, dir)
      } else if (directory?.projectId === projectId) {
        const args = { projectId, binding: directory.binding }
        if (action === 'forget') {
          const next = await invoke<Binding>('forget_experiment_directory', args)
          clearRepository(directory.binding)
          publish(projectId, next)
        } else await invoke('open_experiment_directory', { ...args, target: action })
      }
    } catch (e) {
      if (generation.current === id) setError(typeof e === 'string' ? e : '目录操作失败，请重新关联。')
    } finally {
      if (generation.current === id) setBusy(false)
    }
  }
  return {
    desktop,
    busy,
    error,
    directory: directory?.projectId === projectId ? directory : undefined,
    perform,
  }
}
