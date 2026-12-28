import { useEffect, useState, useRef } from 'react'
import type { Paper, Source } from '../../shared/model'
import { useVerifiedOriginal } from './useVersionReview'
import { usePdfDocument } from '../reader/usePdfDocument'
import { getText } from '../reader/usePdfFind'
import { sourceAt } from '../reader/shared'

type Props = { paper: Paper; add: (s: Source) => void }
function TextPage({ paper, add, bytes }: Props & { bytes: Uint8Array }) {
  const { pdf, message, unlock } = usePdfDocument(bytes)
  const [page, setPage] = useState(String(paper.page))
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
  if (message || unlock) return <span role="alert">{message || '加密文献请在阅读器中打开后摘录。'}</span>
  if (!pdf) return <span role="status">正在打开文献…</span>
  const current = valid && data?.page === n ? data : undefined
  const whole =
    current && !current.error
      ? sourceAt(paper.id, n, current.text, { start: 0, end: current.text.length })
      : null
  const source = selected ?? whole
  return (
    <div className="stack">
      <div className="row">
        <input
          aria-label="提取页码"
          type="number"
          min={1}
          max={pdf.numPages}
          className="field"
          value={page}
          onChange={(e) => {
            mark(null)
            setPage(e.target.value)
          }}
        />
        <span className="fill muted">/ {pdf.numPages} 页</span>
        <button
          className="btn"
          disabled={!whole || whole.quote.length > 12000}
          onClick={() => whole && add(whole)}
        >
          选用本页
        </button>
        <button
          className="btn"
          disabled={!selected || selected.quote.length > 12000}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => selected && add(selected)}
        >
          选用选区
        </button>
      </div>
      {!valid ? (
        <span className="muted">请输入有效页码</span>
      ) : !current ? (
        <span role="status">正在读取原文…</span>
      ) : current.error ? (
        <span role="alert">{current.error}</span>
      ) : (
        <textarea
          key={n}
          ref={el}
          readOnly
          aria-label="本页文字"
          className="field"
          rows={6}
          value={current.text}
          onSelect={(e) => {
            const { selectionStart: start, selectionEnd: end } = e.currentTarget
            mark(start === end ? null : sourceAt(paper.id, n, current.text, { start, end }))
          }}
        />
      )}
      {source && source.quote.length > 12000 && (
        <span className="muted">请在上方选取不超过 12,000 字符的原文。</span>
      )}
    </div>
  )
}
export default function MatrixPage(props: Props) {
  const file = useVerifiedOriginal(props.paper)
  if (!file?.bytes) return <span className="muted">{file?.error ?? '正在读取原件…'}</span>
  return <TextPage {...props} bytes={file.bytes} />
}
