import { useEffect, useMemo, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Paper } from '../../shared/model'
import { getText } from '../reader/usePdfFind'
import { database } from '../workspace/storage'
import { readVersion, versionIssue, type ReadVersion } from './versionMatch'
import type { VersionAnchor } from './versionImpact'
import type { VersionPair } from './versionReview'

type Input = { bytes?: Uint8Array; error?: string }

export function useVerifiedOriginal({ id, size }: Paper) {
  const [input, set] = useState<Input & { id: string }>()
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        if (size > 128 * 1024 ** 2 || !/^[0-9a-f]{64}$/.test(id)) throw Error()
        const bytes = await database.readPdf(id)
        if (!active || bytes.length !== size) throw Error()
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))
        if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== id) throw Error()
        if (active) set({ id, bytes })
      } catch {
        if (active) set({ id, error: '原件缺失或文件校验失败，请重新导入' })
      }
    })()
    return () => {
      active = false
    }
  }, [id, size])
  return input?.id === id ? input : undefined
}
type State = {
  key: string
  progress: number
  total: number
  data?: ReadVersion
  error?: string
  stop?: () => void
}
export function useVersionReview(
  old: PDFDocumentProxy,
  next: PDFDocumentProxy,
  rows: VersionAnchor[],
  { from, to }: VersionPair,
) {
  const [scan, set] = useState<State>()
  const [attempt, retry] = useState(0)
  const key = useMemo(
    () => JSON.stringify([...new Set(rows.filter((r) => !versionIssue(r.source)).map((r) => r.source.page))]),
    [rows],
  )
  useEffect(() => {
    if (key === '[]') return
    const pages = JSON.parse(key) as number[]
    const controller = new AbortController()
    const { signal } = controller
    const doc = (pdf: PDFDocumentProxy, id: string) => ({
      id,
      count: pdf.numPages,
      read: (n: number) => getText(pdf, n),
    })
    const total = pages.length + next.numPages
    const stop = () => {
      controller.abort()
      set({ key, progress: 0, total, error: '已停止核对，未使用部分匹配结果' })
    }
    set({ key, progress: 0, total, stop })
    void readVersion(doc(old, from), pages, doc(next, to), signal, (progress) => {
      if (!signal.aborted && (progress % 4 === 0 || progress === total)) set({ key, progress, total, stop })
    }).then(
      (data) => {
        if (!signal.aborted) set({ key, progress: total, total, data })
      },
      (error: Error) => {
        if (!signal.aborted) set({ key, progress: 0, total, error: error.message })
      },
    )
    return () => controller.abort()
  }, [key, old, next, attempt, from, to])
  return { scan: scan?.key === key && key !== '[]' ? scan : undefined, retry: () => retry((n) => n + 1) }
}
