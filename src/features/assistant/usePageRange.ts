import { useState, useEffect, useRef } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Material } from './materialScope'
import { indexPage } from '../reader/shared'
import { pageRange } from './corpus'

export function usePageRange(
  pdf: PDFDocumentProxy,
  id: string,
  name: string,
  add: (items: Material[]) => void,
  projectFile: boolean,
  onReading?: (value: boolean) => void,
) {
  const [range, setRange] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const generation = useRef(0)
  useEffect(
    () => () => {
      generation.current++
      onReading?.(false)
    },
    [pdf, id, onReading],
  )
  async function read(value = range) {
    if (busy) return
    const pages = pageRange(value, pdf.numPages)
    if (!pages) return setStatus('请填写有效页码，每次最多 64 页。')
    const token = ++generation.current
    setBusy(true)
    onReading?.(true)
    const batch: Material[] = []
    let bytes = 0
    const encoder = new TextEncoder()
    try {
      for (const page of pages) {
        setStatus('正在提取第 ' + page + ' 页')
        const content = await (await pdf.getPage(page)).getTextContent()
        if (token !== generation.current) return
        const text = indexPage(content.items).text
        if (!text.trim()) continue
        bytes += encoder.encode(text).length
        if (text.length > 64000 || bytes > 660000) return setStatus('所选文字过长，请缩小页码范围。')
        batch.push({
          external: true,
          id: id + '-' + page,
          label: name + ' · 第 ' + page + ' 页',
          text,
          source: projectFile ? { paperId: id, page, quote: '' } : undefined,
        })
      }
      if (!projectFile && JSON.stringify(batch.map(({ label, text }) => ({ label, text }))).length > 64000)
        return setStatus('所选文字超过 64,000 字符，请缩小页码范围。')
      if (batch.length) add(batch)
      const empty = pages.length - batch.length
      setStatus('已选择 ' + batch.length + ' 页' + (empty ? '，跳过 ' + empty + ' 页无文字内容' : ''))
    } catch {
      if (token === generation.current) setStatus('未能提取所选页面，请重新选择。')
    } finally {
      if (token === generation.current) {
        setBusy(false)
        onReading?.(false)
      }
    }
  }
  return {
    busy,
    status,
    range,
    change: (value: string) => {
      setRange(value)
      setStatus('')
    },
    read,
  }
}
