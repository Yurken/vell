import { useEffect, useRef, useState } from 'react'

type OpenFile = { file: File; bytes: Uint8Array }

type Position = { page: number; zoom: number }
export type KeepPDF = (files: (File | string)[], position?: Position) => Promise<void>
export type RetainPDF = (position: Position) => Promise<void>

export function useTemporaryFile(keep: KeepPDF, close: () => void) {
  const [opened, setOpened] = useState<OpenFile>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const token = useRef(0)
  const pending = useRef(false)
  useEffect(
    () => () => {
      token.current++
    },
    [],
  )

  async function choose(file?: File) {
    if (!file || pending.current) return
    const current = ++token.current
    setOpened(undefined)
    setLoading(true)
    setError('')
    try {
      if (file.size > 128 * 1024 * 1024) return setError('单份 PDF 不能超过 128 MiB')
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (current !== token.current) return
      const decoder = new TextDecoder()
      const header = decoder.decode(bytes.subarray(0, 10))
      const tail = decoder.decode(bytes.slice(-4096))
      if (!/^%PDF-[12]\.\d/.test(header) || !tail.includes('startxref') || !tail.includes('%%EOF'))
        return setError('请选择完整的 PDF 文件。')
      setOpened({ file, bytes })
    } catch {
      if (current === token.current) setError('无法读取本地文件，请重新选择。')
    } finally {
      if (current === token.current) setLoading(false)
    }
  }

  async function retain(position: Position) {
    if (!opened || pending.current) return
    pending.current = true
    setSaving(true)
    try {
      await keep([opened.file], position)
      close()
    } catch {
      setError('导入失败，请检查存储权限后重试。')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }
  return { opened, error, loading, saving, choose, retain }
}
