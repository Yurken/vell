import { useState, useSyncExternalStore } from 'react'
import { currentProject, type Workspace } from '../../shared/model'
import { isStarter } from '../preview/retain'
import type { useLayout } from '../workspace/useLayout'
import type { usePapers } from '../workspace/usePapers'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { useDrops } from './useDrops'
import { useOpenedArchive } from './useOpenedArchive'

export function useFileIntake(
  workspace: Workspace,
  { overlay, setOverlay, popup }: ReturnType<typeof useLayout>,
  files: ReturnType<typeof usePapers>,
  notify: (s: string) => void,
) {
  const project = currentProject(workspace)
  const { status } = useSyncExternalStore(store.subscribe, store.get)
  const running = project.messages.some((m) => m.busy)
  const disabled = files.busy || !!overlay
  function preview(file: File | string) {
    if (running) return notify('请先停止当前任务，再恢复副本。')
    setArchive(file)
    setOverlay('backup')
  }
  const [dropped, drop] = useState<File | string>()
  const [archive, setArchive] = useState<File | string>()
  const starter = isStarter(workspace)
  const drops = useDrops({
    popup,
    disabled,
    notify,
    backup: preview,
    pdf: (items) => {
      if (starter && items.length === 1) {
        drop(items[0])
        setOverlay('temporary')
        return
      }
      return files.importFiles(items)
    },
  })

  useOpenedArchive({
    disabled: disabled || running || !!drops.pending || status !== 'ready',
    open: preview,
    notify,
  })
  function clearFiles() {
    drop(undefined)
    setArchive(undefined)
  }
  return { dropped, archive, starter, drops, clearFiles }
}
