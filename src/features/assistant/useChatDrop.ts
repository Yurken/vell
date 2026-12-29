import { useLayoutEffect, useState } from 'react'
import { useLatest } from '../../shared/useLatest'
import type { ChatDrop } from '../imports/useDrops'
import type { Assistant } from './useAssistant'
import { appendAttachments, readChatFiles, type ChatFiles } from './chatFiles'

export function useChatDrop(drop: ChatDrop, assistant: Assistant, showFiles: () => void) {
  const latest = useLatest({ assistant, showFiles })
  const [reading, setReading] = useState(false)
  const [incoming, setIncoming] = useState<ChatFiles>()
  const receive = drop.receive
  useLayoutEffect(() => {
    let pending: AbortController | undefined
    const cancel = () => {
      pending?.abort()
      setReading(false)
    }
    window.addEventListener('vell-cover', cancel)
    receive.current = async (files) => {
      if (latest.current.assistant.transfer.pending) return
      pending = new AbortController()
      const { signal } = pending
      setReading(true)
      try {
        const data = await readChatFiles(files, signal)
        const { assistant: a, showFiles: open } = latest.current
        if (
          signal.aborted ||
          a.transfer.pending ||
          document.documentElement.dataset.vellLocked ||
          document.querySelector('dialog[open]')
        )
          return
        if (data.pdfs.length) {
          setIncoming(data)
          open()
        } else {
          const next = appendAttachments(a.materials, data.items)
          if (next.length === a.materials.length) throw Error('文件已在本次资料中。')
          a.setMaterials(next)
          a.focusInput()
        }
      } catch (error) {
        if (!signal.aborted) throw error
      } finally {
        pending = undefined
        if (!signal.aborted) setReading(false)
      }
    }
    return () => {
      receive.current = null
      window.removeEventListener('vell-cover', cancel)
      pending?.abort()
    }
  }, [receive, latest])
  return { reading, incoming, clear: () => setIncoming(undefined) }
}
