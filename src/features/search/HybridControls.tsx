import { limit, type useHybrid } from './useHybrid'
import type { Passage } from './corpus'
type Props = {
  hybrid: ReturnType<typeof useHybrid>
  q: string
  corpus: Passage[]
  ready: boolean
  clear: boolean
  confirmClear: (v: boolean) => void
  setInclude: (v: boolean) => void
}
export function HybridControls({ hybrid, q, corpus, ready, clear, confirmClear, setInclude }: Props) {
  const annotations = corpus.reduce((n, row) => n + (row.hit.annotationId ? 1 : 0), 0)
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
        {corpus.length > limit ? (
          <>
            {corpus.length > 20000 ? '待排序的段落超过 2 万。' : '混合检索每次最多 ' + limit + ' 段。'}
            <strong>请缩小检索范围。</strong>
          </>
        ) : (
          <>
            <strong>由本机服务 127.0.0.1 处理</strong>问题和 {corpus.length} 段资料
            {!!annotations && `（含 ${annotations} 段标注）`}。
          </>
        )}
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
            {hybrid.pending ? (
              <button className="btn" onClick={hybrid.stop}>
                停止检索
              </button>
            ) : (
              <>
                <button
                  className="btn"
                  disabled={!ready}
                  onClick={() => void hybrid.search(q, corpus, false)}
                >
                  关键词排序
                </button>
                <button
                  className="btn primary"
                  aria-describedby="hybrid-scope"
                  disabled={!ready || !hybrid.valid || corpus.length > limit}
                  onClick={() => void hybrid.search(q, corpus, true)}
                >
                  运行混合检索
                </button>
              </>
            )}
          </>
        )}
      </div>
      {hybrid.progress > 0 && (
        <span className="muted" role="status">
          已处理 {hybrid.progress}/{corpus.length} 段 · 复用 {hybrid.reused} 段
        </span>
      )}
      {hybrid.message && <div role="status">{hybrid.message}</div>}
    </div>
  )
}
