import { useEffect, useSyncExternalStore } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { WorkspaceStore } from './store'
import { database } from './storage'
import { installingUpdate } from '../preferences/appUpdates'

export const workspaceStore = new WorkspaceStore(database)
void workspaceStore.init()
export function useWorkspace() {
  const snapshot = useSyncExternalStore(workspaceStore.subscribe, workspaceStore.get)
  useEffect(() => {
    const flush = () => {
      void workspaceStore.flush()
    }
    const handleClose = (event: BeforeUnloadEvent) => {
      if (workspaceStore.dirty()) {
        flush()
        event.preventDefault()
        event.returnValue = true
      }
    }
    const unsubscribe = isTauri()
      ? getCurrentWindow().onCloseRequested(async (event) => {
          event.preventDefault()
          if (installingUpdate()) return
          if (!window.dispatchEvent(new Event('vell-request-close', { cancelable: true }))) return
          if (
            (await workspaceStore.flush()) ||
            !workspaceStore.dirty() ||
            window.confirm('仍有未保存的更改。放弃更改并关闭窗口？')
          ) {
            await getCurrentWindow().destroy()
          }
        })
      : undefined
    if (!isTauri()) window.addEventListener('beforeunload', handleClose)
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('beforeunload', handleClose)
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', flush)
      void unsubscribe?.then((remove) => remove())
    }
  }, [])
  return snapshot
}
