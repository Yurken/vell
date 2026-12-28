import { useEffect, useState, useRef, useCallback } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { importOne } from '../workspace/usePapers'
import { workspaceStore } from '../workspace/useWorkspace'
import { retainAt, type Position, type Destination } from './retain'
import { uid } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { checkExcerpts, type Excerpt } from './excerpts'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { getText } from '../reader/usePdfFind'

type OpenFile = { id: string; file: File; bytes: Uint8Array }
export type RetainPDF = (
  position: Position,
  selection?: { id: string; pdf: PDFDocumentProxy; items: Excerpt[] },
) => Promise<void>

async function fromPath(path: string) {
  const buffer = await invoke<ArrayBuffer>('preview_pdf', { path })
  return new File([buffer], path.split(/[/\\]/).pop() || '临时阅读.pdf', { type: 'application/pdf' })
}

export function useTemporaryFile(
  initial: File | string | undefined,
  dest: Destination,
  close: () => void,
  intercept: (file: File | string) => boolean,
) {
  const gate = useLatest(intercept)
  const [opened, setOpened] = useState<OpenFile>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const token = useRef(0)
  const pending = useRef(false)
  const choose = useCallback(
    async (selected?: File | string, confirmed = false) => {
      if (!selected || pending.current) return
      if (!confirmed && gate.current(selected)) return
      const current = ++token.current
      setOpened(undefined)
      setLoading(true)
      setError('')
      try {
        const file = typeof selected === 'string' ? await fromPath(selected) : selected
        if (current !== token.current) return
        if (file.size > 128 * 1024 * 1024) return setError('单份 PDF 不能超过 128 MiB')
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (current !== token.current) return
        const decoder = new TextDecoder()
        const header = decoder.decode(bytes.subarray(0, 10))
        const tail = decoder.decode(bytes.slice(-4096))
        if (!/^%PDF-[12]\.\d/.test(header) || !tail.includes('startxref') || !tail.includes('%%EOF'))
          return setError('请选择完整的 PDF 文件。')
        setOpened({ id: uid(), file, bytes })
      } catch (e) {
        if (current === token.current) setError(typeof e === 'string' ? e : '无法读取本地文件，请重新选择。')
      } finally {
        if (current === token.current) setLoading(false)
      }
    },
    [gate],
  )
  useEffect(() => {
    const generation = token
    if (initial) void choose(initial)
    let active = true
    const sub = isTauri()
      ? getCurrentWebview().onDragDropEvent(({ payload }) => {
          if (!active || payload.type !== 'drop' || document.documentElement.dataset.vellLocked) return
          if (payload.paths.length !== 1) {
            setError('临时阅读每次打开一份 PDF。')
            return
          }
          void choose(payload.paths[0])
        })
      : undefined
    return () => {
      generation.current++
      active = false
      void sub?.then((cleanup) => cleanup())
    }
  }, [initial, choose])

  const retain: RetainPDF = async (position, selection) => {
    if (!opened || pending.current) return
    if (!dest.id && !dest.name?.trim()) {
      setError('请输入新项目名称。')
      return
    }
    pending.current = true
    setSaving(true)
    setError('')
    try {
      if (selection) {
        if (selection.id !== opened.id) throw Error('文献已经更换，请重新选择摘录。')
        await checkExcerpts(selection.items, opened.id, selection.pdf.numPages, async (n) => {
          try {
            return await getText(selection.pdf, n)
          } catch {
            throw Error('无法核对第 ' + n + ' 页，摘录仍保留在临时阅读中。')
          }
        })
      }
      const file = await importOne(opened.file)
      workspaceStore.edit((w) => retainAt(w, file, position, dest, selection?.items))
      close()
    } catch (e) {
      setError(
        typeof e === 'string' ? e : e instanceof Error ? e.message : '导入失败，请检查存储权限后重试。',
      )
    } finally {
      pending.current = false
      setSaving(false)
    }
  }
  return { opened, error, loading, saving, choose, retain }
}
