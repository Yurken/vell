import { useLatest } from '../../shared/useLatest'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { route, readDrop, type Drop, type Input } from './files'

type Receive = (files: Input[]) => Promise<void>
export type ChatDrop = {
  over: boolean
  receive: RefObject<Receive | null>
}

type Options = {
  disabled: boolean
  backup: (file: File | string) => void
  pdf: (files: (string | File)[]) => void | Promise<void>
  notify: (message: string) => void
}
function busy() {
  return Boolean(document.documentElement.dataset.vellLocked || document.querySelector('dialog[open]'))
}

function destination(element?: EventTarget | null) {
  return element instanceof Element && element.closest('[data-chat-drop]') ? 'chat' : 'workspace'
}

// In Wry 0.54 AppKit passes window points, while WebView2 supplies physical pixels.
export function desktopDestination(position?: { x: number; y: number }) {
  if (!position) return 'workspace'
  const scale = /Mac/.test(navigator.platform) ? 1 : window.devicePixelRatio || 1
  return destination(document.elementFromPoint(position.x / scale, position.y / scale))
}

export function useDrops(options: Options) {
  const [over, hover] = useState<'chat' | 'workspace'>()
  const chat = useRef<Receive | null>(null)
  const [pending, set] = useState<Drop>()
  const latest = useLatest({ ...options, pending })
  useEffect(() => {
    const blocked = () => latest.current.disabled || !!latest.current.pending || busy()
    let mounted = true
    let reading = false
    async function receive(files: Input[], zone: 'chat' | 'workspace') {
      if (!mounted || reading || blocked()) return
      reading = true
      try {
        if (zone === 'chat') {
          if (!chat.current) return latest.current.notify('请先返回当前对话。')
          await chat.current(files)
          return
        }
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
          if (payload.type === 'leave' || reading || blocked()) return hover(undefined)
          const zone = desktopDestination(payload.position)
          hover(payload.type === 'drop' ? undefined : zone)
          if (payload.type === 'drop') void receive(payload.paths, zone)
        })
      : undefined
    function drag(event: DragEvent) {
      const data = event.dataTransfer
      if (!data?.types.includes('Files')) return
      event.preventDefault()
      if (desktop) return
      if (event.type === 'dragleave') {
        if (!event.relatedTarget) hover(undefined)
        return
      }
      if (reading || blocked()) return hover(undefined)
      const zone = destination(event.target)
      hover(event.type === 'drop' ? undefined : zone)
      if (event.type === 'drop') void receive(Array.from(data.files), zone)
    }
    const leave = () => hover(undefined)
    window.addEventListener('vell-cover', leave)
    window.addEventListener('dragend', leave)
    const events = ['dragover', 'dragleave', 'drop'] as const
    for (const type of events) window.addEventListener(type, drag)
    return () => {
      mounted = false
      window.removeEventListener('vell-cover', leave)
      window.removeEventListener('dragend', leave)
      void subscription?.then((remove) => remove())
      for (const type of events) window.removeEventListener(type, drag)
    }
  }, [latest])
  return {
    dropping: over === 'workspace',
    chat: { over: over === 'chat', receive: chat },
    pending,
    close: () => set(undefined),
  }
}
