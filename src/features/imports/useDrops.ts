import { useLatest } from '../../shared/useLatest'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { route, readDrop, type Drop, type Input } from './files'

type Receive = (files: Input[]) => Promise<void>
const dragEvents = ['dragover', 'dragleave', 'drop'] as const
export type ChatDrop = {
  over: boolean
  receive: RefObject<Receive | null>
}

type Options = {
  popup?: Window
  disabled: boolean
  backup: (file: File | string) => void
  pdf: (files: (string | File)[]) => void | Promise<void>
  notify: (message: string) => void
}
function busy() {
  return Boolean(document.documentElement.dataset.vellLocked || document.querySelector('dialog[open], .task-panel'))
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
  const { popup } = options
  const [over, hover] = useState<'chat' | 'workspace'>()
  const chat = useRef<Receive | null>(null)
  const panelDrag = useRef<((event: DragEvent) => void) | null>(null)
  const [pending, set] = useState<Drop>()
  const latest = useLatest({ ...options, pending })
  useEffect(() => {
    const blocked = () =>
      latest.current.disabled ||
      !!latest.current.pending ||
      busy() ||
      latest.current.popup?.document?.querySelector('dialog[open], .task-panel')
    let mounted = true
    let reading = false
    async function receive(files: Input[], zone: 'chat' | 'workspace') {
      if (!mounted || reading || blocked()) return
      reading = true
      try {
        if (zone === 'chat') {
          if (!chat.current) return latest.current.notify('请先返回当前会话。')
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
      const detached = event.currentTarget === latest.current.popup
      if (desktop && !detached) return
      if (event.type === 'dragleave') {
        if (!event.relatedTarget) hover(undefined)
        return
      }
      if (reading || blocked()) return hover(undefined)
      const zone = detached ? 'chat' : destination(event.target)
      hover(event.type === 'drop' ? undefined : zone)
      if (event.type === 'drop') void receive(Array.from(data.files), zone)
    }
    const leave = () => hover(undefined)
    panelDrag.current = drag
    window.addEventListener('vell-cover', leave)
    window.addEventListener('dragend', leave)
    for (const type of dragEvents) window.addEventListener(type, drag)
    return () => {
      mounted = false
      panelDrag.current = null
      window.removeEventListener('vell-cover', leave)
      window.removeEventListener('dragend', leave)
      void subscription?.then((remove) => remove())
      for (const type of dragEvents) window.removeEventListener(type, drag)
    }
  }, [latest])
  // Preserve in-flight reads and the native drop subscription across detach/dock.
  useEffect(() => {
    const drag = panelDrag.current
    if (!popup || !drag) return
    const leave = () => hover(undefined)
    popup.addEventListener('dragend', leave)
    for (const type of dragEvents) popup.addEventListener(type, drag)
    return () => {
      popup.removeEventListener('dragend', leave)
      for (const type of dragEvents) popup.removeEventListener(type, drag)
      leave()
    }
  }, [popup])
  return {
    dropping: over === 'workspace',
    chat: { over: over === 'chat', receive: chat },
    pending,
    close: () => set(undefined),
  }
}
