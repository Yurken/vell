import { useState } from 'react'
import { ExternalLink, Globe } from 'lucide-react'
import type { WebExcerpt } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { openResource } from '../tools/useTools'
import { publicAddress } from './address'

export function WebCitation({ source: s }: { source: WebExcerpt }) {
  const [visible, show] = useState(false)
  const [error, fail] = useState('')
  const url = publicAddress(s.url)
  const enabled =
    url &&
    [
      'arxiv.org',
      'dblp.org',
      'openreview.net',
      'www.semanticscholar.org',
      'patents.google.com',
      'github.com',
      'pubmed.ncbi.nlm.nih.gov',
      'pmc.ncbi.nlm.nih.gov',
      'doi.org',
    ].includes(new URL(url).hostname)
  return (
    <>
      <button className="cite cut" onClick={() => show(true)} title={s.title}>
        <Globe />
        网页 · {s.title}
      </button>
      {visible && (
        <TaskPanel title="网页来源" onClose={() => show(false)}>
          <strong>{s.title}</strong>
          <span className="muted">
            {[s.authors, s.year, s.doi, '访问日期 ' + s.accessed].filter(Boolean).join(' · ')}
          </span>
          {url && (
            <div className="row">
              <input
                aria-label="原网页地址"
                className="field fill"
                onFocus={(e) => e.target.select()}
                readOnly
                value={url}
              />
              {enabled && (
                <button
                  className="btn"
                  onClick={() => void openResource(url).catch(() => fail('无法打开链接，可复制上方地址。'))}
                >
                  <ExternalLink />
                  打开原网页
                </button>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {s.quote && <blockquote className="quote">{s.quote}</blockquote>}
        </TaskPanel>
      )}
    </>
  )
}
