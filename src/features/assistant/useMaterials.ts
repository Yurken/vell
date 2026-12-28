import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { indexPage } from '../reader/shared'
import { uid } from '../../shared/model'

type LoadedFile = { file: File; name: string; id: string; data?: Uint8Array; text?: string; error?: string }

export function useLocalFile(file?: File) {
  const [loaded, setLoaded] = useState<LoadedFile>()
  useEffect(() => {
    if (!file) return
    let active = true
    const result = { file, name: file.name, id: uid() }
    const pdf = /\.pdf$/i.test(file.name)
    if (!pdf && !/\.(md|txt|markdown|csv|tsv)$/i.test(file.name)) {
      setLoaded({ ...result, error: '请选择 PDF、Markdown、TXT、CSV 或 TSV 文件。' })
      return
    }
    const limit = pdf ? 128 : 2
    if (file.size > limit * 1024 * 1024) {
      setLoaded({ ...result, error: '文件大小超过 ' + limit + ' MiB。' })
      return
    }
    void file
      .arrayBuffer()
      .then((buffer) => {
        if (!active) return
        if (pdf) return setLoaded({ ...result, data: new Uint8Array(buffer) })
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
        if (text.includes('\0')) throw Error()
        setLoaded({ ...result, text })
      })
      .catch(() => {
        if (active)
          setLoaded({
            ...result,
            error: pdf ? '文件无法读取，请重新选择。' : '文件无法读取，请选择 UTF-8 文本。',
          })
      })
    return () => {
      active = false
    }
  }, [file])
  return file && loaded?.file === file ? loaded : undefined
}

// Match the finished read to both the document and page, including rapid jumps.
export function useMaterialPage(pdf: PDFDocumentProxy | undefined, number: number) {
  const [result, setResult] = useState<{
    pdf: PDFDocumentProxy
    number: number
    text?: string
    error?: string
  }>()
  useEffect(() => {
    if (!pdf || !Number.isInteger(number) || number < 1 || number > pdf.numPages) return
    let active = true
    void pdf
      .getPage(number)
      .then((page) => page.getTextContent())
      .then((content) => {
        if (active) setResult({ pdf, number, text: indexPage(content.items).text })
      })
      .catch(() => {
        if (active) setResult({ pdf, number, error: '此页文字提取失败，请选择其他页。' })
      })
    return () => {
      active = false
    }
  }, [pdf, number])
  return result && result.pdf === pdf && result.number === number ? result : undefined
}
