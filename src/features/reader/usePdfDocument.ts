import { useEffect, useState } from 'react'
import { PasswordResponses } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { openPdfDocument } from './pdfDocument'

type LoadResult = {
  pdf?: PDFDocumentProxy
  unlock?: (password: string) => void
  message?: string
}

export function usePdfDocument(data?: Uint8Array) {
  const [loaded, setLoaded] = useState<(LoadResult & { bytes: Uint8Array }) | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!data) return
    let active = true
    const task = openPdfDocument(data)
    task.onPassword = (accept: (password: string) => void, reason: number) => {
      if (!active) return
      setLoaded({
        bytes: data,
        unlock: (password) => {
          setLoaded(null)
          accept(password)
        },
        message: reason === PasswordResponses.INCORRECT_PASSWORD ? '密码不正确，请重试。' : '',
      })
    }
    void task.promise.then(
      (pdf) => {
        if (active) setLoaded({ pdf, bytes: data })
      },
      () => {
        if (active) setLoaded({ bytes: data, message: '无法打开 PDF，请检查文件是否完整。' })
      },
    )
    return () => {
      active = false
      void task.destroy().catch(() => undefined)
    }
  }, [attempt, data])

  return {
    ...(loaded?.bytes === data ? loaded : {}),
    retry: () => {
      setLoaded(null)
      setAttempt((previous) => previous + 1)
    },
  }
}
