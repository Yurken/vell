import { OcrPanel } from './OcrPanel'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useLayoutEffect, useRef, useState } from 'react'
import { FilePenLine, NotebookPen, Trash2 } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import { areaRect, type Area } from './annotations'
import type { AnnotationTools } from './useAnnotations'
import type { PdfAnnotation, ReaderProps, TextMap } from './shared'
import { InkChoices, StyleChoices } from './AnnotationControls'
import { colorOf, styleFields, styleOf } from './markup'
import { CaptionPicker } from './CaptionPicker'
import { annotationText } from './captions'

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

type Context = Pick<ReaderProps, 'onClip' | 'onInsert' | 'prepare' | 'matrixAction'> & {
  pdf: PDFDocumentProxy
}
function AnnotationEditor({
  tools,
  pdf,
  prepare,
  matrixAction,
  entry,
  map,
  onClip,
  onInsert,
}: Context & {
  tools: AnnotationTools
  entry: PdfAnnotation
  map?: TextMap
}) {
  const [note, setNote] = useState(entry.note)
  const [source, setSource] = useState(entry.source)
  const [style, setStyle] = useState(styleOf(entry))
  const [color, setColor] = useState(colorOf(entry))
  const isPage = style === 'page'
  const shape = source.rect && !source.textRegion
  const empty = isPage && !note.trim()
  const changed = style !== styleOf(entry) || color !== colorOf(entry)
  function save() {
    if (empty) return
    const next = { ...entry, source, note: note.trim(), ...(changed ? styleFields(style, color) : {}) }
    tools.save(next)
  }
  function transfer(action: ReaderProps['onClip']) {
    const text = annotationText({ ...entry, source, note })
    save()
    action(source, text)
  }
  return (
    <Dialog
      title={isPage ? '第 ' + source.page + ' 页备注' : shape ? '框选标注' : '文字标注'}
      draft={{ note, source, style, color }}
      onClose={tools.close}
    >
      {!isPage &&
        (source.rect && (shape || !source.quote) ? (
          map && <AreaPreview area={source.rect} map={map} />
        ) : (
          <blockquote className="quote rd-quote">{source.quote}</blockquote>
        ))}
      <div className="row wrap">
        <StyleChoices value={style} onChange={setStyle} />
        <InkChoices value={color} onChange={setColor} />
      </div>
      {shape && <CaptionPicker source={source} text={map?.text ?? ''} change={setSource} />}
      {shape && (
        <OcrPanel
          image={{ pdf, source }}
          prepare={prepare}
          close={() => {
            if (note !== entry.note || changed || source !== entry.source) save()
            else tools.close()
          }}
          action={note.trim() ? '追加到备注' : '填入备注'}
          append={(value) => setNote((t) => [t.trimEnd(), value].filter(Boolean).join('\n\n'))}
        />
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
        <button className="btn" disabled={empty} onClick={() => transfer(onClip)}>
          <NotebookPen />
          存为笔记
        </button>
        {!isPage && matrixAction?.(source, annotationText({ ...entry, source, note }))}
        <button className="btn" disabled={empty} onClick={() => transfer(onInsert)}>
          <FilePenLine />
          用于文稿
        </button>
        <div className="fill" />
        <button className="btn primary" disabled={empty} onClick={save}>
          保存标注
        </button>
      </div>
    </Dialog>
  )
}

export function AnnotationDialogs({
  tools,
  pdf,
  prepare,
  matrixAction,
  map,
  onClip,
  onInsert,
}: Context & {
  tools: AnnotationTools
  map?: TextMap
}) {
  if (tools.editing)
    return (
      <AnnotationEditor
        pdf={pdf}
        prepare={prepare}
        matrixAction={matrixAction}
        tools={tools}
        entry={tools.editing}
        map={map}
        onClip={onClip}
        onInsert={onInsert}
      />
    )
  return null
}
