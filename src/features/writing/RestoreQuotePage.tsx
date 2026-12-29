import type { Paper } from '../../shared/model'
import { CancelEdit } from '../../shared/ui'
import { useVerifiedOriginal } from '../library/useVersionReview'
import { useRestoreQuote } from './useRestoreQuote'
import type { QuoteTarget } from './quoteRepair'
import { beginQuoteSelection } from './quoteSelection'
import './restoreQuote.css'

type Props = { paper: Paper; target: QuoteTarget; done: () => void }

function TextSelection({ paper, target, done, bytes }: Props & { bytes: Uint8Array }) {
  const { el, selected, current, problem, issue, select, save } = useRestoreQuote(paper, target, bytes, done)
  if (problem) return <span role="alert">{problem}</span>
  if (!current) return <span role="status">正在读取本页文字…</span>
  return (
    <>
      <textarea
        aria-label="本页文字"
        className="field restore-quote-text"
        readOnly
        ref={el}
        rows={10}
        value={current.text}
        onSelect={select}
        onKeyDown={beginQuoteSelection}
      />
      {issue ? (
        <span role="alert">{issue}</span>
      ) : selected ? (
        <blockquote className="quote restore-quote-preview">{selected.quote}</blockquote>
      ) : (
        <span className="muted">请在本页选取对应的原句。</span>
      )}
      <div className="actions">
        <CancelEdit />
        <button
          type="button"
          className="btn primary"
          disabled={!selected || !!issue}
          onMouseDown={(e) => e.preventDefault()}
          onClick={save}
        >
          补回原句
        </button>
      </div>
    </>
  )
}

export default function RestoreQuotePage(props: Props) {
  const file = useVerifiedOriginal(props.paper)
  if (file?.error) return <span role="alert">{file.error}</span>
  if (!file?.bytes) return <span role="status">正在核对原件…</span>
  return <TextSelection {...props} bytes={file.bytes} />
}
