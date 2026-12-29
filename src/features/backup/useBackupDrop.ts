import { invoke } from '@tauri-apps/api/core'
import { useCallback, useEffect, useRef } from 'react'
import { uid } from '../../shared/model'

function revoke(dropId: string) {
  // Native expiry remains a fallback if the webview has already gone away.
  void invoke('revoke_backup_preview', { dropId }).catch(() => {})
}

export function useBackupDrop() {
  const mounted = useRef(false)
  const grant = useRef<string | undefined>(undefined)
  const close = useCallback(() => {
    if (grant.current) revoke(grant.current)
    grant.current = undefined
  }, [])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      close()
    }
  }, [close])

  async function preview<T>(read: (dropId: string) => Promise<T>, show: (next: T) => void) {
    if (!mounted.current) return
    const id = uid()
    grant.current = id
    try {
      const next = await read(id)
      if (grant.current === id) show(next)
      else revoke(id)
    } catch (error) {
      if (grant.current === id) grant.current = undefined
      revoke(id)
      throw error
    }
  }
  return { preview, close }
}
