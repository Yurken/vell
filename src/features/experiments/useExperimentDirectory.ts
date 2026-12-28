import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'

type Binding = { name: string; binding: string }
export type LocalDirectory = Binding & { projectId: string }

// The host owns the path and its authorization. Neither is a Project field.
export function useExperimentDirectory(projectId: string) {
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
    void invoke<Binding | null>('experiment_directory', { projectId })
      .then((dir) => {
        if (generation.current === id) setDirectory(dir ? { ...dir, projectId } : undefined)
      })
      .catch(() => {
        if (generation.current === id) setError('无法读取本机目录关联。')
      })
      .finally(() => {
        if (generation.current === id) setBusy(false)
      })
    return invalidate
  }, [projectId, desktop])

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
        if (dir && generation.current === id) setDirectory({ ...dir, projectId })
      } else if (directory?.projectId === projectId) {
        const args = { projectId, binding: directory.binding }
        if (action === 'forget') {
          await invoke('forget_experiment_directory', args)
          if (generation.current === id) setDirectory(undefined)
        } else await invoke('open_experiment_directory', { ...args, target: action })
      }
    } catch (e) {
      if (generation.current === id) setError(typeof e === 'string' ? e : '目录操作失败，请重新关联。')
    } finally {
      if (generation.current === id) setBusy(false)
    }
  }
  return { desktop, busy, error, directory, perform }
}
