import { useLatest } from '../../shared/useLatest'
import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { route, readDrop, type Drop } from './files'

type Options = {
  disabled: boolean
  backup: (file: File | string) => void
  pdf: (files: (string | File)[]) => void | Promise<void>
  notify: (message: string) => void
}
function busy() {
  return Boolean(document.documentElement.dataset.vellLocked || document.querySelector('dialog[open]'))
}

export function useDrops(options: Options) {
  const [dropping, hover] = useState(false)
  const [pending, set] = useState<Drop>()
  const latest = useLatest({ ...options, pending })
  useEffect(() => {
    const blocked = () => latest.current.disabled || !!latest.current.pending || busy()
    let mounted = true
    let reading = false
    async function receive(files: (File | string)[]) {
      if (!mounted || reading || blocked()) return
      reading = true
      try {
        const target = route(files)
        if (target === 'backup') {
          latest.current.backup(files[0])
          return
        }
        if (target === 'pdf') {
          await latest.current.pdf(files)
          return
        }
        const drop = await readDrop(files[0], target)
        if (mounted && !blocked()) set(drop)
      } catch (error) {
        if (mounted && !busy())
          latest.current.notify(
            error instanceof Error
              ? error.message
              : typeof error === 'string'
                ? error
                : '文件读取失败，请重试。',
          )
      } finally {
        reading = false
      }
    }
    const desktop = isTauri()
    const subscription = desktop
      ? getCurrentWebview().onDragDropEvent(({ payload }) => {
          if (!mounted) return
          hover(!reading && !blocked() && (payload.type === 'enter' || payload.type === 'over'))
          if (payload.type === 'drop') void receive(payload.paths)
        })
      : undefined
    function drag(event: DragEvent) {
      const data = event.dataTransfer
      if (!data?.types.includes('Files')) return
      event.preventDefault()
      if (desktop) return
      hover(!reading && !blocked() && event.type === 'dragover')
      if (event.type === 'drop') void receive(Array.from(data.files))
    }
    const events = ['dragover', 'dragleave', 'drop'] as const
    for (const type of events) window.addEventListener(type, drag)
    return () => {
      mounted = false
      void subscription?.then((remove) => remove())
      for (const type of events) window.removeEventListener(type, drag)
    }
  }, [latest])
  return { dropping, pending, close: () => set(undefined) }
}
