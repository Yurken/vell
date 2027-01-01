import { limit, type useHybrid } from './useHybrid'
import { keywordLimit, type Passage } from './corpus'
import { measurementQuery } from './measurements'
type Props = {
  hybrid: ReturnType<typeof useHybrid>
  q: string
  corpus: Passage[]
  keywords: Passage[]
  ready: boolean
  clear: boolean
  confirmClear: (v: boolean) => void
  setInclude: (v: boolean) => void
}
export function HybridScope({ corpus }: Pick<Props, 'corpus'>) {
  const annotations = corpus.reduce((n, row) => n + (row.hit.annotationId ? 1 : 0), 0)
  return (
    <>
      仅混合检索会将问题和最多 {corpus.length} 段资料
      {!!annotations && `（含 ${annotations} 段标注）`}交给<strong>本机服务 127.0.0.1</strong> 处理。
    </>
  )
}

export function HybridAction({ hybrid, q, corpus, ready }: Pick<Props, 'hybrid' | 'q' | 'corpus' | 'ready'>) {
  if (hybrid.pending)
    return (
      <button className="btn" onClick={hybrid.stop}>
        停止检索
      </button>
    )
  return (
    <button
      className="btn primary"
      aria-describedby="hybrid-scope"
      disabled={!ready || !hybrid.valid || !corpus.length || corpus.length > limit}
      onClick={() => void hybrid.search(q, corpus, true)}
    >
      运行混合检索
    </button>
  )
}

export function HybridControls({ hybrid, q, corpus, keywords, ready, clear, confirmClear, setInclude }: Props) {
  return (
    <div className="search-advanced">
      <div className="row">
        <input
          className="field fill"
          aria-label="本机向量模型"
          value={hybrid.cfg.model}
          placeholder="向量模型名称"
          disabled={hybrid.pending}
          onChange={(e) => hybrid.change({ ...hybrid.cfg, model: e.target.value })}
        />
        <label className="row">
          本机端口
          <input
            className="field inline-value"
            aria-label="本机端口"
            type="number"
            step={1}
            min={1}
            max={65535}
            disabled={hybrid.pending}
            value={hybrid.cfg.port}
            onChange={(e) => hybrid.change({ ...hybrid.cfg, port: e.target.value })}
          />
        </label>
      </div>
      <p className="hint" id="hybrid-scope">
        关键词排序无需模型。
        {keywords.length !== corpus.length && 'LaTeX 附属文件、导言和文末源码仅参与关键词排序。'}
        {keywords.length > keywordLimit && '待排序的段落超过 2 万，请缩小范围。'}
        {corpus.length > limit ? (
          <>
            混合检索每次最多 {limit} 段。
            <strong>请缩小检索范围。</strong>
          </>
        ) : corpus.length ? (
          <HybridScope corpus={corpus} />
        ) : null}
      </p>
      <div className="row wrap">
        {clear ? (
          <>
            <span>清除全部项目的本机检索索引？</span>
            <button className="ghost" onClick={() => confirmClear(false)}>
              取消
            </button>
            <button
              className="btn"
              onClick={() => {
                setInclude(false)
                confirmClear(false)
                void hybrid.clear()
              }}
            >
              确认清除
            </button>
          </>
        ) : (
          <>
            <button className="ghost" disabled={hybrid.pending} onClick={() => confirmClear(true)}>
              清除索引
            </button>
            <div className="fill" />
            {!hybrid.pending && (
              <button
                className="btn"
                aria-describedby="hybrid-scope"
                disabled={!ready || !keywords.length || keywords.length > keywordLimit}
                onClick={() => void hybrid.search(q, keywords, false)}
              >
                关键词排序
              </button>
            )}
            <HybridAction hybrid={hybrid} q={q} corpus={corpus} ready={ready} />
          </>
        )}
      </div>
      {hybrid.progress > 0 && (
        <span className="muted" role="status">
          {hybrid.total < corpus.length && (measurementQuery(q) ? '按数值' : '按编号') + '筛去 ' + (corpus.length - hybrid.total) + ' 段 · '}
          向量检索 {hybrid.progress}/{hybrid.total} 段 · 复用 {hybrid.reused} 段
        </span>
      )}
      {hybrid.message && <div role="status">{hybrid.message}</div>}
    </div>
  )
}
