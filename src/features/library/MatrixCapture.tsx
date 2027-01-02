import { useState, lazy, Suspense } from 'react'
import { X } from 'lucide-react'
import type { Paper, Source } from '../../shared/model'
import { TaskPanel, IconButton } from '../../shared/ui'
import { anchorKey } from '../reader/annotations'
import { matrixRequest } from './matrixRequest'
import { excerptsFor } from './matrixSuggestions'
import { LocalMatrixReview } from './MatrixReview'
import { MatrixSelections } from './MatrixSelections'
import { useMatrixCapture } from './useMatrixCapture'
import type { LibraryProps, Extract } from './shared'
import './matrixCapture.css'
const MatrixPage = lazy(() => import('./MatrixPage'))

type Props = {
  papers: Paper[]
  excerpts: Map<string, Extract[]>
  controls: Pick<LibraryProps, 'project' | 'edit' | 'prepare'>
  close: () => void
  missing: number
  initial?: Source[]
}
export default function MatrixCapture({ papers, excerpts, controls, close, missing, initial }: Props) {
  const [review, show] = useState(false)
  const { project, edit, prepare } = controls
  const capture = useMatrixCapture(project, papers, close, initial)
  const { paper, items, byPage, keys, add, remove, locate, read, dismiss } = capture
  if (!paper)
    return (
      <TaskPanel title="从原文提取" onClose={close}>
        请先补充全文或选择参与对比的文献。
      </TaskPanel>
    )
  const options = excerptsFor(
    paper,
    (excerpts.get(paper.id) ?? []).map((r) => r.source),
  )
  const picked = new Map<string, number>()
  for (const { paperId } of items) picked.set(paperId, (picked.get(paperId) ?? 0) + 1)
  if (review)
    return (
      <LocalMatrixReview
        project={project}
        edit={edit}
        sources={items}
        close={() => show(false)}
        finish={capture.finish}
      />
    )
  return (
    <TaskPanel title="从原文提取" onClose={dismiss}>
      <div className="stack matrix-capture">
        {!!capture.previous && (
          <div className="row">
            <button className="link fill" onClick={capture.resume}>
              继续上次选材 · {capture.previous} 条
            </button>
            <IconButton label="清除上次选材" onClick={capture.clear}>
              <X />
            </IconButton>
          </div>
        )}
        {!!capture.skipped && (
          <span role="status">已跳过 {capture.skipped} 条不在当前对比范围内的原文。</span>
        )}
        <select
          className="field"
          aria-label="选择对比文献"
          value={paper.id}
          onChange={(e) => capture.choose(e.target.value)}
        >
          {papers.map((f, i) => (
            <option key={f.id} value={f.id}>
              {i + 1} · {f.title}
              {picked.has(f.id) ? ' · 已选 ' + picked.get(f.id) + ' 条' : ''} ·{' '}
              {capture.status.get(f.id) ?? '原件待检查'}
            </option>
          ))}
        </select>
        <div className="segments">
          <button aria-pressed={!byPage} onClick={() => read(false)}>
            摘录与标注
          </button>
          <button aria-pressed={byPage} onClick={() => read(true)}>
            按页选择
          </button>
        </div>
        {!byPage ? (
          <div className="scroller capture-excerpts">
            {!options.length && <div className="hint">暂无文字摘录，可按页选择原文。</div>}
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
          <div className="capture-page">
            <Suspense fallback={null}>
              <MatrixPage
                key={paper.id + ':' + capture.jump.key}
                paper={paper}
                add={add}
                initialPage={capture.pages.get(paper.id)}
                target={capture.jump.source}
                onStatus={capture.onStatus}
                onPage={capture.onPage}
              />
            </Suspense>
          </div>
        )}
        {!!missing && <span className="hint">{missing} 篇缺少全文，保留在对比表中。</span>}
        {!!items.length && <MatrixSelections {...{ items, papers, locate, remove }} />}
        {capture.limit && <span role="alert">未加入该条。一次最多 24 条原文，共 52,000 字符。</span>}
      </div>
      <div className="actions wrap">
        <span className="muted fill">
          已选 {items.length} 条{picked.size > 1 ? ' · ' + picked.size + ' 篇' : ''}
        </span>
        <button className="btn" disabled={!items.length} onClick={() => show(true)}>
          手动填表
        </button>
        {prepare && (
          <button
            className="btn primary"
            disabled={!items.length}
            onClick={() => {
              prepare({ ...matrixRequest(items), onAccepted: dismiss })
            }}
          >
            提取对比项
          </button>
        )}
      </div>
    </TaskPanel>
  )
}
