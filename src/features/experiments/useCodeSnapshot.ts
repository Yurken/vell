import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { uid, type CodeFile, type CodeSnapshot } from '../../shared/model'
import type { LocalDirectory } from './useExperimentDirectory'
import { validSnapshots, type Listing } from './snapshotData'

function release(token?: string) {
  if (token) void invoke('release_code_directory', { token }).catch(() => undefined)
}

export function useCodeSnapshot() {
  const [listing, setListing] = useState<Listing>()
  const [preview, setPreview] = useState<CodeSnapshot>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [exported, setExported] = useState('')
  const grant = useRef('')
  const active = useRef(0)

  useEffect(
    () => () => {
      active.current++
      release(grant.current)
    },
    [],
  )

  function clear() {
    setError('')
    setExported('')
  }
  function reset() {
    release(grant.current)
    grant.current = ''
    setListing(undefined)
    setPreview(undefined)
    clear()
  }

  function cancel() {
    active.current++
    setBusy('')
    reset()
  }

  async function task(label: string, operation: (id: number) => Promise<void>) {
    const id = ++active.current
    clear()
    setBusy(label)
    try {
      await operation(id)
    } catch (e) {
      if (active.current === id) setError(typeof e === 'string' ? e : '操作失败，请重新选择本地目录。')
    } finally {
      if (active.current === id) setBusy('')
    }
  }
  function list(directory?: LocalDirectory, logs = false) {
    void task('正在检查文件…', async (id) => {
      const result = directory
        ? await invoke<Listing>('scan_experiment_directory', {
            projectId: directory.projectId,
            binding: directory.binding,
            logs,
          })
        : await invoke<Listing | null>('choose_code_directory')
      if (!result) return
      if (active.current !== id) return release(result.token)
      reset()
      grant.current = result.token
      setListing(result)
    })
  }
  function read(paths: string[], readLog?: (file: CodeFile) => void) {
    if (!listing) return
    const token = listing.token
    setListing(undefined)
    grant.current = ''
    void task('正在核对文件…', async (id) => {
      const files = await invoke<CodeFile[]>('read_code_files', { token, paths })
      if (active.current !== id) return
      const snapshot = {
        id: uid(),
        name: '快照 ' + new Date().toLocaleString('zh-CN'),
        files,
        created: Date.now(),
      }
      const listed = new Map(listing.files.map((item) => [item.path, item.sha256]))
      if (
        !validSnapshots([snapshot]) ||
        files.length !== paths.length ||
        files.some((f, i) => f.path !== paths[i] || listed.get(f.path) !== f.sha256)
      ) {
        setError('文件已变化或路径冲突，请重新选择。')
        return
      }
      if (readLog) readLog(files[0])
      else setPreview(snapshot)
    })
  }
  function exportTo(snapshot: CodeSnapshot) {
    void task('正在导出…', async (id) => {
      const name = await invoke<string | null>('export_code_snapshot', { files: snapshot.files })
      if (active.current === id && name) setExported('已导出到新目录 ' + name)
    })
  }
  return {
    desktop: isTauri(),
    listing,
    preview,
    setPreview,
    busy,
    error,
    exported,
    choose: () => list(),
    list,
    read,
    exportTo,
    cancel,
    clear,
  }
}
