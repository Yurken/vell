import { useLayoutEffect } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useLatest } from '../../shared/useLatest'

type Intake = {
  disabled: boolean
  open: (path: string) => void
  notify: (message: string) => void
}

const invalid = '请打开单个本机 .vell 文件。'
const expired = '打开请求已过期，请重新打开备份。'
const failed = '无法打开备份，请检查文件后重试。'
const notices = new Set([
  invalid,
  expired,
  failed,
  '待打开的备份已达上限，请处理后重试。',
  '请从 Vell 主窗口打开备份。',
])

function localFile(path: unknown): path is string {
  if (typeof path !== 'string' || /\p{Cc}/u.test(path) || !/[^/\\]\.vell$/i.test(path)) return false
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)) return false
  return /^\/(?![\\/])/.test(path) || /^(?:\\\\\?\\)?[a-z]:[\\/](?![\\/])[^:]+$/i.test(path)
}

// WorkArea remounts on project switch. Only the current owner may deliver an
// in-flight result. The rest of the FIFO, including deduplication, stays native.
type Channel = {
  resume?: () => void
  reading?: boolean
  wanted?: boolean
  file?: { path: string; until: number }
  timer?: number
  notice?: string
}
let main: Channel | undefined

function expire(channel: Channel) {
  channel.file = undefined
  channel.notice = expired
  channel.wanted = true
  channel.resume?.()
}

async function take(channel: Channel) {
  channel.reading = true
  channel.wanted = false
  // Leave a margin for loading the preview before the native 60 s grant ends.
  const until = Date.now() + 59000
  try {
    const path = await invoke<string | null>('take_pending_backup')
    if (channel !== main || typeof path !== 'string') return
    if (!localFile(path)) channel.notice = invalid
    else {
      channel.file = { path, until }
      channel.timer = window.setTimeout(() => expire(channel), Math.max(0, until - Date.now()))
    }
  } catch (error) {
    // Unsupported hosts may reject unknown commands. Never display IPC error
    // details or a path supplied in an exception.
    if (typeof error === 'string' && notices.has(error)) channel.notice = error
  } finally {
    channel.reading = false
    channel.resume?.()
  }
}

export function useOpenedArchive(options: Intake) {
  const latest = useLatest(options)
  useLayoutEffect(() => {
    if (!isTauri()) return
    const channel: Channel = (main ??= {})
    let ready = false
    let opening = false
    let dialog: Element | null = null
    function resume() {
      if (channel.resume !== resume || !ready) return
      dialog = document.querySelector('dialog[open], .task-panel')
      const { disabled, open, notify } = latest.current
      if (disabled || document.documentElement.dataset.vellLocked || dialog) {
        opening = false
        return
      }
      if (opening || channel.reading) return
      if (channel.file) {
        const file = channel.file
        channel.file = undefined
        window.clearTimeout(channel.timer)
        if (Date.now() >= file.until) return expire(channel)
        // Do not let a second event race React's commit of the backup dialog.
        opening = true
        channel.wanted = true
        open(file.path)
        return
      }
      if (channel.notice) {
        notify(channel.notice)
        channel.notice = undefined
      }
      if (channel.wanted) void take(channel)
    }
    channel.resume = resume
    function signal() {
      if (channel.resume !== resume) return
      channel.wanted = true
      resume()
    }
    const observer = new MutationObserver((changes) => {
      const changed = changes.some((c) => {
        if (c.type === 'attributes')
          return c.target === document.documentElement || c.target instanceof HTMLDialogElement
        // Removing a dialog directly need not dispatch a close event.
        for (const node of c.removedNodes) if (node instanceof HTMLDialogElement) return true
        return false
      })
      if (changed || (dialog && !dialog.isConnected)) signal()
      else if (opening && document.querySelector('dialog[open], .task-panel')) resume()
    })
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributeFilter: ['open', 'data-vell-locked'],
    })
    const subscription = listen('vell-open-archive', signal)
    const start = () => {
      ready = true
      signal()
    }
    void subscription.then(start, start)
    return () => {
      observer.disconnect()
      void subscription.then((stop) => stop()).catch(() => {})
      if (channel.resume === resume) channel.resume = undefined
      queueMicrotask(() => {
        if (channel === main && !channel.resume) {
          window.clearTimeout(channel.timer)
          channel.file = undefined
          main = undefined
        }
      })
    }
  }, [latest])
  useLayoutEffect(() => {
    // Saving and editing can toggle disabled often. Only an outstanding request
    // needs another chance, not a fresh native query after every autosave.
    main?.resume?.()
  }, [options.disabled])
}
