import { TaskPanel } from '../../shared/ui'
import type { LibraryProps } from './shared'
import type { Finding } from './surveyFindings'
import { useSurveyPreview } from './useSurveyPreview'
import { SurveyPreviewRow } from './SurveyPreviewRow'
import { Pager } from './Pager'
import './survey.css'

export function SurveyDialog({
  controls,
  rows,
  onClose,
}: {
  controls: LibraryProps
  rows: Finding[]
  onClose: () => void
}) {
  const { project: p } = controls
  const review = useSurveyPreview(controls, rows, onClose)
  const { view, creating, draft, counts, change, filter, target, chosen, visible } = review
  const append = creating
    ? '创建文稿'
    : view.section
      ? '写入章节'
      : draft?.id === p.draftId
        ? '追加到现稿'
        : '追加到文稿'
  return (
    <TaskPanel placement="wide" title="综述预览" onClose={onClose}>
      <div className="segments">
        <button aria-pressed={creating} onClick={() => target('new')}>
          新建文稿
        </button>
        <button aria-pressed={!creating} onClick={() => target(p.draftId)}>
          加入现稿
        </button>
      </div>
      <div className="row survey-destination">
        {creating ? (
          <label className="fill">
            文稿标题
            <input className="field" value={view.title} onChange={(e) => change({ title: e.target.value })} />
          </label>
        ) : (
          <label className="fill">
            目标文稿
            <select className="field" value={view.draftId} onChange={(e) => target(e.target.value)}>
              {!draft && (
                <option value={view.draftId} disabled>
                  已移除
                </option>
              )}
              {p.drafts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title || '未命名文稿'}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="fill">
          写入位置
          <select
            className="field"
            value={view.section}
            onChange={(e) => change({ section: e.target.value })}
          >
            <option value="">文稿末尾</option>
            {draft?.blocks
              .filter((b) => b.section)
              .map((b, i) => (
                <option key={b.id} value={b.id}>
                  {i + 1} · {b.text || '未命名章节'} · 节末
                </option>
              ))}
            <option value="new">新建章节</option>
          </select>
        </label>
      </div>
      {view.section === 'new' && (
        <input
          className="field"
          aria-label="新章节标题"
          placeholder="新章节标题"
          value={view.heading}
          onChange={(e) => change({ heading: e.target.value })}
        />
      )}
      <div className="row">
        <input
          type="search"
          className="field fill"
          placeholder="文献、原句或段落"
          aria-label="筛选综述项"
          value={view.query}
          onChange={(e) => filter({ query: e.target.value })}
        />
        <select
          className="field survey-scope"
          aria-label="综述范围"
          value={view.filter}
          onChange={(e) => filter({ filter: e.target.value as typeof view.filter })}
        >
          {(['全部', '新增', '已写入', '有变化'] as const).map((s) => (
            <option key={s} value={s}>
              {s} · {counts[s]}
            </option>
          ))}
        </select>
        {(view.approved.size > 0 || view.excluded.size > 0) && (
          <button className="ghost" onClick={() => change({ approved: new Map(), excluded: new Set() })}>
            仅选新增
          </button>
        )}
      </div>
      <Pager name="综述" {...review.pager} />
      <div ref={review.list} className="lib-options lib-preview stack survey-preview">
        {visible.map((row) => {
          const paper = review.papers.get(row.finding.paperId)
          return (
            paper && (
              <SurveyPreviewRow key={row.key} controls={controls} row={row} paper={paper} review={review} />
            )
          )
        })}
        {!visible.length && <p className="muted">{rows.length ? '没有匹配的综述项。' : '未选择结论。'}</p>}
      </div>
      {review.problem && (
        <span role="alert" className="red">
          {review.problem}
        </span>
      )}
      <div className="actions">
        <span className="fill muted">
          已选 {chosen.length} / {rows.length}
        </span>
        <button className="btn" onClick={onClose}>
          返回对比表
        </button>
        <button className="btn primary" disabled={!review.enabled} onClick={review.apply}>
          {append} · {chosen.length} 段
        </button>
      </div>
    </TaskPanel>
  )
}
