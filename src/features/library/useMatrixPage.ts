import { useState, useEffect, useRef } from 'react'
import type { Paper, Source } from '../../shared/model'
import { usePdfDocument } from '../reader/usePdfDocument'
import { getText } from '../reader/usePdfFind'
import { sourceAt, locateSource } from '../reader/shared'

export type PageInput = {
  paper: Paper
  initialPage?: number
  target?: Source
  onPage: (paperId: string, page: number) => void
  onStatus: (paperId: string, status: string) => void
}

export function useMatrixPage(
  { paper, initialPage, target, onPage, onStatus }: PageInput,
  bytes: Uint8Array,
) {
  const { pdf, message, unlock } = usePdfDocument(bytes)
  const [page, setPage] = useState(String(initialPage ?? paper.page))
  const [data, set] = useState<{ page: number; text: string; error?: string }>()
  const [selected, mark] = useState<Source | null>(null)
  const el = useRef<HTMLTextAreaElement>(null)
  const n = Number(page)
  const valid = !!pdf && Number.isInteger(n) && n > 0 && n <= pdf.numPages
  useEffect(() => {
    if (!pdf || !valid) return
    let alive = true
    const next = window.setTimeout(
      () =>
        void getText(pdf, n).then(
          (text) => {
            if (alive)
              set({
                page: n,
                text,
                error: !text.trim()
                  ? '本页无可用文字，请在阅读器中识别。'
                  : text.length > 160000
                    ? '本页文字过长，请在阅读器中摘录。'
                    : undefined,
              })
          },
          () => {
            if (alive) set({ page: n, text: '', error: '无法提取本页文字，请换页。' })
          },
        ),
      120,
    )
    return () => {
      alive = false
      clearTimeout(next)
    }
  }, [n, pdf, valid])
  useEffect(() => {
    const field = el.current
    if (!field || !data || data.error || data.page !== n || !valid) return
    const update = () => {
      const { selectionStart: start, selectionEnd: end } = field
      mark(start === end ? null : sourceAt(paper.id, n, data.text, { start, end }))
    }
    field.addEventListener('select', update)
    field.addEventListener('selectionchange', update)
    return () => {
      field.removeEventListener('select', update)
      field.removeEventListener('selectionchange', update)
    }
  }, [n, data, paper.id, valid])
  const current = valid && data?.page === n ? data : undefined
  const whole =
    current && !current.error
      ? sourceAt(paper.id, n, current.text, { start: 0, end: current.text.length })
      : null
  const source = selected ?? whole
  useEffect(() => {
    if (valid) onPage(paper.id, n)
  }, [valid, n, paper.id, onPage])
  const availability = message
    ? 'PDF 无法打开'
    : unlock
      ? '需要密码'
      : !pdf
        ? '打开中'
        : !current
          ? '原件可用'
          : current.error
            ? '第 ' + n + ' 页不可提取'
            : '第 ' + n + ' 页可提取'
  useEffect(() => onStatus(paper.id, availability), [paper.id, onStatus, availability])
  const [issue, problem] = useState<string>()
  useEffect(() => {
    const field = el.current
    if (
      !field ||
      !target ||
      !current ||
      current.error ||
      current.page !== target.page ||
      target.paperId !== paper.id
    )
      return
    const { span, error } = locateSource(current.text, target)
    problem(error)
    if (span) {
      field.focus()
      field.setSelectionRange(span.start, span.end)
    }
  }, [current, target, paper.id])
  return {
    message,
    unlock,
    pdf,
    page,
    valid,
    current,
    whole,
    selected,
    mark,
    source,
    el,
    n,
    issue: target?.page === n ? issue : undefined,
    setPage,
  }
}
