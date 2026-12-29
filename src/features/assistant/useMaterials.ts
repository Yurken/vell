import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { indexPage } from '../reader/shared'
import { nameOf } from '../imports/files'
import { readAttachment, readPdf, type LocalFile } from './chatFiles'

type LoadedFile = {
  file: LocalFile
  name: string
  id: string
  data?: Uint8Array
  text?: string
  error?: string
  captureOrigin?: 'ocr'
}

export function useLocalFile(file?: LocalFile) {
  const [loaded, setLoaded] = useState<LoadedFile>()
  useEffect(() => {
    setLoaded(undefined)
    if (!file) return
    const controller = new AbortController()
    const { signal } = controller
    const result = { file, name: nameOf(file.input), id: file.id }
    async function read(input: LocalFile['input']) {
      try {
        if (/\.pdf$/i.test(result.name)) {
          const data = await readPdf(input)
          if (!signal.aborted) setLoaded({ ...result, data })
        } else {
          const { label, text, captureOrigin } = await readAttachment(input, signal)
          if (!signal.aborted)
            setLoaded({
              ...result,
              name: label,
              text,
              captureOrigin: captureOrigin === 'ocr' ? 'ocr' : undefined,
            })
        }
      } catch (err) {
        if (!signal.aborted)
          setLoaded({
            ...result,
            error:
              err instanceof Error && !(err instanceof DOMException)
                ? err.message
                : '文件无法读取，请重新选择。',
          })
      }
    }
    void read(file.input)
    return () => controller.abort()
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
