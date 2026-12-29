import { useRef, useState } from 'react'
import type { Archive } from './shared'
import { loadDraft, selectedDraft } from './localDraft'

type Run = (label: string, task: () => Promise<void>) => Promise<void>
export function useDraftPicker(
  run: Run,
  setBusy: (message: string) => void,
  clear: () => void,
  ready: (draft: Pick<Archive, 'projects' | 'active'>) => Promise<void>,
) {
  const [draft, show] = useState<Archive>()
  const input = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | undefined>(undefined)
  return {
    input,
    draft,
    read: (file: File) => run('正在读取草稿…', async () => show(await loadDraft(file))),
    verify: (ids: string[]) =>
      run('正在核对原件…', async () => {
        if (!draft || pending.current) return
        const request = new AbortController()
        pending.current = request
        try {
          const source = await selectedDraft(draft, ids, request.signal, (n, count) =>
            setBusy('核对原件 · ' + n + ' / ' + count),
          )
          if (!source || request.signal.aborted) return
          await ready(source)
          show(undefined)
        } finally {
          pending.current = undefined
        }
      }),
    cancel: () => {
      if (pending.current) {
        pending.current.abort()
        return
      }
      show(undefined)
      clear()
    },
  }
}
