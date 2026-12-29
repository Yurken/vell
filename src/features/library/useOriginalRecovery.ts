import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { importOne, verifyOriginal } from '../workspace/usePapers'
import { projectNames } from '../workspace/projectNames'
import {
  attachOriginals,
  availableOriginals,
  canAttach,
  type OriginalRequest,
  type Supply,
} from './originals'

const changed = '本机资料已变化，请重新核对原件。'

export function useOriginalRecovery(
  projectId: string,
  rows: OriginalRequest[],
  close: () => void,
  onRecovered?: () => void,
) {
  const workspace = useSyncExternalStore(store.subscribe, store.get).data
  const local = useMemo(
    () => workspace && availableOriginals(workspace, projectId, rows),
    [workspace, projectId, rows],
  )
  const names = useMemo(() => projectNames(workspace?.projects ?? []), [workspace?.projects])
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const pending = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  function cancel() {
    active.current = false
    close()
  }
  async function run(task: () => Promise<Supply[]>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    fail('')
    try {
      const items = await task()
      if (!active.current || !items.length) return
      if (!(await store.flush())) throw Error('请先处理工作区的保存问题。')
      const current = store.get().data
      if (!active.current) return
      if (!current || !canAttach(current, projectId, items)) throw Error(changed)
      store.editProject(projectId, (p) => attachOriginals(p, items))
      close()
      onRecovered?.()
    } catch (error) {
      if (active.current)
        fail(
          error instanceof Error
            ? error.message
            : typeof error === 'string'
              ? error
              : '原件不可用，请重新选择 PDF。',
        )
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }

  function attachLocal() {
    return run(async () => {
      const matched: Supply[] = []
      for (const row of rows) {
        if (!active.current) return []
        const id = row.source.paperId
        const data = local?.get(id)
        if (!data) throw Error(changed)
        await verifyOriginal(id, data.size)
        matched.push({ row, donorId: data.projectId, file: { id, size: data.size } })
      }
      return matched
    })
  }
  function select(file?: File) {
    if (rows.length !== 1) return
    if (!file && !isTauri()) return picker.current?.click()
    return run(async () => {
      const selected =
        file ?? (await open({ multiple: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] }))
      if (!selected || !active.current) return []
      const row = rows[0]
      const match = await importOne(selected, row.source.paperId)
      return [{ row, file: match }]
    })
  }
  return { busy, error, local, names, picker, attachLocal, select, cancel }
}
