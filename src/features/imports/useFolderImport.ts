import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { EditProject } from '../../shared/model'
import { importOne } from '../workspace/usePapers'
import { fileBatch, localListing, selectedEntries, type Folder, type Layout, type Imported } from './folder'

type Summary = {
  added: number
  restored: number
  existing: number
  first?: string
  failed: { relative: string; reason: string }[]
  pending: string[]
}
function release(f?: Folder) {
  if (f?.token) void invoke('release_pdf_folder', { token: f.token }).catch(() => {})
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function useFolderImport(edit: EditProject) {
  const [folder, setFolder] = useState<Folder>()
  const [selected, select] = useState(new Set<string>())
  const [result, setResult] = useState<Summary>()
  const [progress, report] = useState<number>()
  const [choosing, scan] = useState(false)
  const [error, warn] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  const current = useRef<Folder | undefined>(undefined)
  const active = useRef(false)
  const running = useRef(false)
  const stopped = useRef(false)
  const retrying = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      stopped.current = true
      release(current.current)
      current.current = undefined
    }
  }, [])
  function accept(next: Folder) {
    if (!active.current) {
      release(next)
      return
    }
    release(current.current)
    current.current = next
    setFolder(next)
    const retry =
      retrying.current && folder && result
        ? {
            name: folder.name,
            paths: new Set([...result.failed.map((row) => row.relative), ...result.pending]),
          }
        : undefined
    const ids = selectedEntries(next, retry)
    select(ids)
    setResult(undefined)
    warn(retry && ids.size < retry.paths.size ? '部分文件未找到，请核对已选文件。' : '')
  }
  async function choose(retry = false) {
    if (running.current || choosing) return
    warn('')
    retrying.current = retry
    if (!isTauri()) {
      ref.current?.click()
      return
    }
    scan(true)
    try {
      const f = await invoke<Folder | null>('choose_pdf_folder')
      if (f) accept(f)
    } catch (e) {
      warn(message(e))
    } finally {
      scan(false)
    }
  }
  function files(list: File[]) {
    if (list.length) accept(localListing(list))
  }
  async function start(layout: Layout) {
    if (!folder || running.current || choosing || result || !selected.size) return
    running.current = true
    stopped.current = false
    report(0)
    warn('')
    const entries = folder.entries.filter((row) => selected.has(row.id))
    const summary: Summary = { added: 0, restored: 0, existing: 0, failed: [], pending: [] }
    let batch: Imported[] = []
    function commit() {
      if (!batch.length) return
      edit((p) => {
        const counts = fileBatch(p, batch, layout)
        summary.added += counts.added
        summary.existing += counts.existing
        summary.restored += counts.restored
      })
      summary.first ??= batch[0].id
      batch = []
    }
    let done = 0
    try {
      for (const row of entries) {
        if (!active.current || stopped.current) break
        try {
          const value = row.file
            ? await importOne(row.file)
            : await invoke<Omit<Imported, 'relative'>>('import_folder_pdf', {
                token: folder.token,
                id: row.id,
              })
          batch.push({ ...value, relative: row.relative })
        } catch (e) {
          summary.failed.push({ relative: row.relative, reason: message(e) })
        }
        done++
        if (batch.length >= 12) commit()
        if (active.current) report(done)
      }
      commit()
      summary.pending = entries.slice(done).map((row) => row.relative)
      if (active.current) setResult(summary)
    } catch (e) {
      warn(message(e))
      setFolder(undefined)
    } finally {
      if (current.current === folder) {
        release(folder)
        current.current = undefined
      }
      running.current = false
      report(undefined)
    }
  }
  return {
    folder,
    selected,
    select,
    result,
    progress,
    choosing,
    error,
    ref,
    choose,
    files,
    start,
    stop: () => {
      stopped.current = true
    },
  }
}
