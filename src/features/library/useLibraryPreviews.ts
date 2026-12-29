import { useEffect, useState } from 'react'
import type { Paper } from '../../shared/model'
import { database } from '../workspace/storage'
import { previewOf, type PaperPreview } from './paperPreview'
import { perPage } from './pagination'
import { hasPdf, type Entry } from './records'

// Read the first page only. Cache derived text by immutable PDF hash, never
// buffers or project fields. A locked workspace drops its session cache.
const cache = new Map<string, PaperPreview>()
if (typeof window !== 'undefined') window.addEventListener('vell-cover', () => cache.clear())

async function read(id: string, signal: AbortSignal) {
  const { openPdfDocument } = await import('../reader/pdfDocument')
  signal.throwIfAborted()
  const bytes = await database.readPdf(id)
  signal.throwIfAborted()
  const task = openPdfDocument(bytes)
  const stop = () => {
    void task.destroy().catch(() => {})
  }
  const timer = window.setTimeout(stop, 10000)
  signal.addEventListener('abort', stop, { once: true })
  try {
    const pdf = await task.promise
    const [meta, text] = await Promise.all([
      pdf.getMetadata().catch(() => undefined),
      pdf
        .getPage(1)
        .then((page) => page.getTextContent())
        .catch(() => undefined),
    ])
    return previewOf(meta?.info, Object.fromEntries(meta?.metadata ?? []), text?.items ?? [], pdf.numPages)
  } finally {
    window.clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    if (!task.destroyed) await task.destroy().catch(() => {})
  }
}

export const initialPreviews = () => new Map(cache)
export function useLibraryPreviews(
  visible: Entry[],
  papers: Paper[],
  enabled: boolean,
  set: React.Dispatch<React.SetStateAction<Map<string, PaperPreview>>>,
) {
  // In large collections only inspect the current page. Keep the queue
  // stable while preview text arrives, even when sorting by author or title.
  const queue = enabled
    ? [
        ...new Set(
          [...visible.filter(hasPdf), ...(papers.length <= 2 * perPage ? papers : [])]
            .filter((p) => p.size <= 32 * 1024 ** 2 && /^[a-f0-9]{64}$/.test(p.id))
            .map((p) => p.id),
        ),
      ].join(' ')
    : ''
  const [reading, setReading] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const abort = () => controller.abort()
    window.addEventListener('vell-cover', abort)
    const jobs = queue.split(' ').filter((id) => id && !cache.has(id))
    const task = window.setTimeout(async () => {
      if (!jobs.length) return setReading(false)
      setReading(true)
      let changed = new Map<string, PaperPreview>()
      let last = 0
      for (const id of jobs) {
        if (signal.aborted) return
        const data = await read(id, signal).catch(() => undefined)
        if (signal.aborted) return
        if (data) {
          changed.set(id, data)
        }
        if (performance.now() - last > 150 || id === jobs.at(-1)) {
          const updates = changed
          if (updates.size) {
            for (const [key, value] of updates) {
              if (cache.size >= 300) cache.delete(cache.keys().next().value!)
              cache.set(key, value)
            }
            set((prev) => new Map([...prev, ...updates]))
          }
          changed = new Map()
          last = performance.now()
        }
      }
      setReading(false)
    }, 70)
    return () => {
      window.clearTimeout(task)
      window.removeEventListener('vell-cover', abort)
      abort()
    }
  }, [queue, set])
  return reading
}
