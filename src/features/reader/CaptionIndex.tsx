import { useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { TaskPanel } from '../../shared/ui'
import type { AnnotationTools } from './useAnnotations'
import { useCaptionIndex } from './useCaptionIndex'
import { indexedCaptions } from './captions'

export function CaptionIndex({
  pdf,
  paperId,
  tools,
}: {
  pdf: PDFDocumentProxy
  paperId: string
  tools: AnnotationTools
}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(60)
  const { found, through, failed } = useCaptionIndex(pdf, paperId)
  const ready = through === pdf.numPages
  const needle = query.trim().toLowerCase()
  const rows = indexedCaptions(found, tools.annotations).filter(
    ({ source, mark }) =>
      !needle || source.quote.toLowerCase().includes(needle) || mark?.note.toLowerCase().includes(needle),
  )
  return (
    <TaskPanel placement="top" title="图表目录" onClose={tools.close}>
      <div className="row">
        <input
          aria-label="搜索图表题注"
          className="field fill"
          type="search"
          placeholder="搜索题注或备注"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(60)
          }}
        />
        <span className="muted" role="status">
          {ready ? rows.length + ' 条' : '正在检查 ' + through + ' / ' + pdf.numPages + ' 页'}
        </span>
      </div>
      {failed > 0 && <span className="muted">{failed} 页文字读取失败</span>}
      {ready && !rows.length && (
        <div className="empty">
          {needle ? '没有匹配的题注' : '未找到带编号的图表题注'}
          {!needle && (
            <button
              className="btn"
              onClick={() => {
                tools.setTools(true)
                tools.draw('area')
              }}
            >
              手动框选
            </button>
          )}
        </div>
      )}
      <div className="rd-caption-index">
        {rows.slice(0, limit).map(({ source, mark }) => (
          <div className="rd-index-entry" key={mark?.id ?? source.page + '-' + source.start}>
            <button
              className="rd-caption-option"
              onClick={() => tools.locate(source)}
              title={mark ? '定位图表与题注' : '定位题注'}
            >
              <span className="muted">
                第 {source.page} 页 · {mark ? '已关联' : '候选题注'}
              </span>
              <strong>{source.quote}</strong>
            </button>
            {mark ? (
              <button
                className="btn"
                onClick={() => {
                  tools.locate(source)
                  tools.open(source, mark)
                }}
              >
                编辑图表
              </button>
            ) : (
              <button className="btn" onClick={() => tools.beginFigure(source)}>
                框选图表
              </button>
            )}
          </div>
        ))}
        {rows.length > limit && (
          <button className="ghost" onClick={() => setLimit(limit + 60)}>
            显示更多
          </button>
        )}
      </div>
    </TaskPanel>
  )
}
