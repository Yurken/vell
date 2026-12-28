import { useLayoutEffect, useRef, useState } from 'react'
import { FilePenLine, NotebookPen, Trash2 } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import { areaRect, type Area } from './annotations'
import type { AnnotationTools } from './useAnnotations'
import type { PdfAnnotation, ReaderProps, TextMap } from './shared'

// A crop is just a view of the current canvas. Only the normalized area and
// any user-written note enter the workspace, never an encoded image.
function AreaPreview({ area, map }: { area: Area; map: TextMap }) {
  const target = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const page = map.layer.parentElement?.querySelector('canvas')
    const canvas = target.current
    if (!page || !canvas) return
    const rect = areaRect(area, page.width, page.height)
    if (!rect) return
    const scale = Math.min(1, 950 / rect.width, 500 / rect.height)
    canvas.width = Math.max(1, Math.round(rect.width * scale))
    canvas.height = Math.max(1, Math.round(rect.height * scale))
    canvas
      .getContext('2d')
      ?.drawImage(page, rect.left, rect.top, rect.width, rect.height, 0, 0, canvas.width, canvas.height)
  }, [area, map])
  return <canvas className="rd-crop" ref={target} aria-label="框选预览" />
}

function AnnotationEditor({
  tools,
  entry,
  map,
  onClip,
  onInsert,
}: Pick<ReaderProps, 'onClip' | 'onInsert'> & {
  tools: AnnotationTools
  entry: PdfAnnotation
  map?: TextMap
}) {
  const [note, setNote] = useState(entry.note)
  const { source } = entry
  function transfer(action: ReaderProps['onClip']) {
    const text = note.trim() || source.quote
    tools.save(note)
    action(source, text)
  }
  return (
    <Dialog title={source.rect ? '框选标注' : '文字标注'} onClose={tools.close}>
      {source.rect ? (
        map && <AreaPreview area={source.rect} map={map} />
      ) : (
        <blockquote className="quote rd-quote">{source.quote}</blockquote>
      )}
      <label>
        备注
        <textarea
          data-focus
          aria-label="备注"
          className="field"
          rows={4}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="row wrap">
        {tools.saved && (
          <IconButton label="删除标注" onClick={tools.remove}>
            <Trash2 />
          </IconButton>
        )}
        <button className="btn" onClick={() => transfer(onClip)}>
          <NotebookPen />
          存为笔记
        </button>
        <button className="btn" onClick={() => transfer(onInsert)}>
          <FilePenLine />
          用于文稿
        </button>
        <div className="fill" />
        <button className="btn primary" onClick={() => tools.save(note)}>
          保存标注
        </button>
      </div>
    </Dialog>
  )
}

export function AnnotationDialogs({
  tools,
  map,
  onClip,
  onInsert,
}: Pick<ReaderProps, 'onClip' | 'onInsert'> & {
  tools: AnnotationTools
  map?: TextMap
}) {
  if (tools.editing)
    return (
      <AnnotationEditor tools={tools} entry={tools.editing} map={map} onClip={onClip} onInsert={onInsert} />
    )
  if (tools.mode !== 'list') return null
  return (
    <Dialog title="文献标注" onClose={tools.close}>
      {!tools.annotations.length && <div className="empty">暂无标注</div>}
      <div className="rd-outline">
        {[...tools.annotations]
          .sort((a, b) => a.source.page - b.source.page)
          .map(({ source, id, note }) => (
            <button className="list-row" key={id} onClick={() => tools.locate(source)}>
              <span className="muted">第 {source.page} 页</span>
              <span className="fill">{note || source.quote || '框选区域'}</span>
            </button>
          ))}
      </div>
    </Dialog>
  )
}
