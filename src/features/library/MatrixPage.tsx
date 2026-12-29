import { useEffect } from 'react'
import type { Source } from '../../shared/model'
import { useVerifiedOriginal } from './useVersionReview'
import { sourceAt } from '../reader/shared'
import { useMatrixPage, type PageInput } from './useMatrixPage'

type Props = PageInput & { add: (s: Source) => void }
function TextPage({ add, bytes, ...input }: Props & { bytes: Uint8Array }) {
  const { paper } = input
  const { message, unlock, pdf, page, valid, current, whole, selected, mark, source, el, n, issue, setPage } =
    useMatrixPage(input, bytes)
  if (message || unlock) return <span role="alert">{message || '加密文献请在阅读器中打开后摘录。'}</span>
  if (!pdf) return <span role="status">正在打开文献…</span>
  return (
    <div className="stack">
      <div className="row wrap">
        <input
          aria-label="提取页码"
          type="number"
          min={1}
          max={pdf.numPages}
          className="field inline-value"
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
      {issue && <span role="alert">{issue}</span>}
      {source && source.quote.length > 12000 && (
        <span className="muted">请在上方选取不超过 12,000 字符的原文。</span>
      )}
    </div>
  )
}
export default function MatrixPage(props: Props) {
  const { paper, onStatus } = props
  const file = useVerifiedOriginal(paper)
  useEffect(() => {
    if (!file?.bytes) onStatus(paper.id, file?.error ? '原件不可用' : '校验中')
  }, [paper.id, onStatus, file])
  if (!file?.bytes) return <span className="muted">{file?.error ?? '正在读取原件…'}</span>
  return <TextPage {...props} bytes={file.bytes} />
}
