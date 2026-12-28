import { useState, lazy, Suspense } from 'react'
import { X } from 'lucide-react'
import type { Paper, Source } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { anchorKey } from '../reader/annotations'
import { matrixRequest } from './matrixRequest'
import { excerptsFor } from './matrixSuggestions'
import { LocalMatrixReview } from './MatrixReview'
import type { LibraryProps, Extract } from './shared'
import './matrixCapture.css'
const MatrixPage = lazy(() => import('./MatrixPage'))

type Props = {
  papers: Paper[]
  excerpts: Map<string, Extract[]>
  controls: LibraryProps
  close: () => void
  missing: number
}
export default function MatrixCapture({ papers, excerpts, controls, close, missing }: Props) {
  const [id, choose] = useState(papers[0]?.id)
  const [page, read] = useState(false)
  const [items, set] = useState<Source[]>([])
  const [review, show] = useState(false)
  const { project, edit, prepare } = controls
  const paper = papers.find((f) => f.id === id) ?? papers[0]
  if (!paper)
    return (
      <Dialog title="从原文提取" onClose={close}>
        请先补充全文。
      </Dialog>
    )
  const options = excerptsFor(
    paper,
    (excerpts.get(paper.id) ?? []).map((r) => r.source),
  )
  const keys = new Set(items.map(anchorKey))
  const remove = (s: Source) => set(items.filter((item) => anchorKey(item) !== anchorKey(s)))
  const add = (s: Source) => {
    if (!keys.has(anchorKey(s))) set([...items, s])
  }
  const count = items.reduce((n, s) => n + s.quote.length, 0)
  const limit = count > 52000 || items.length > 24
  const ready = items.length > 0 && !limit
  if (review)
    return (
      <LocalMatrixReview
        project={project}
        edit={edit}
        sources={items}
        close={() => show(false)}
        finish={close}
      />
    )
  return (
    <Dialog title="从原文提取" onClose={close}>
      <div className="stack matrix-capture">
        <select
          className="field"
          aria-label="选择对比文献"
          value={paper.id}
          onChange={(e) => choose(e.target.value)}
        >
          {papers.map((f, i) => (
            <option key={f.id} value={f.id}>
              {i + 1} · {f.title}
            </option>
          ))}
        </select>
        <div className="segments">
          <button aria-pressed={!page} onClick={() => read(false)}>
            摘录与标注
          </button>
          <button aria-pressed={page} onClick={() => read(true)}>
            按页选择
          </button>
        </div>
        {!page ? (
          <div className="scroller capture-excerpts">
            {!options.length && <div className="muted">暂无文字摘录，可按页选择原文。</div>}
            {options.map((s) => (
              <label className="row" key={anchorKey(s)}>
                <input
                  type="checkbox"
                  checked={keys.has(anchorKey(s))}
                  onChange={(e) => (e.target.checked ? add(s) : remove(s))}
                />
                <span className="muted">第 {s.page} 页</span>
                <span className="fill">{s.quote}</span>
              </label>
            ))}
          </div>
        ) : (
          <Suspense fallback={null}>
            <MatrixPage key={paper.id} paper={paper} add={add} />
          </Suspense>
        )}
        {!!missing && <span className="muted">{missing} 篇缺少全文，保留在对比表中。</span>}
        {!!items.length && (
          <div className="scroller capture-chosen">
            {items.map((s, i) => (
              <div className="row" key={anchorKey(s)}>
                <span className="muted">E{i + 1}</span>
                <details className="fill">
                  <summary>
                    {papers.find((f) => f.id === s.paperId)?.title} · 第 {s.page} 页
                  </summary>
                  <blockquote className="quote">{s.quote}</blockquote>
                </details>
                <IconButton label={'移除 E' + (i + 1)} onClick={() => remove(s)}>
                  <X />
                </IconButton>
              </div>
            ))}
          </div>
        )}
        {limit && <span role="alert">一次最多 24 条原文，共 52,000 字符。</span>}
      </div>
      <div className="actions wrap">
        <span className="muted fill">已选 {items.length} 条</span>
        <button className="btn" disabled={!ready} onClick={() => show(true)}>
          手动填表
        </button>
        {prepare && (
          <button
            className="btn primary"
            disabled={!ready}
            onClick={() => {
              close()
              prepare(matrixRequest(items))
            }}
          >
            交给 Vell
          </button>
        )}
      </div>
    </Dialog>
  )
}
