import { OcrPanel } from './OcrPanel'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useState } from 'react'
import { FilePenLine, NotebookPen, Trash2 } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import { AreaPreview } from './AreaPreview'
import type { AnnotationTools } from './useAnnotations'
import type { PdfAnnotation, ReaderProps, TextMap } from './shared'
import { InkChoices, StyleChoices } from './AnnotationControls'
import { colorOf, styleFields, styleOf } from './markup'
import { CaptionPicker } from './CaptionPicker'
import { annotationText } from './captions'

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
  const [recognized, setRecognized] = useState<string>()
  const [pending, setPending] = useState(false)
  const combined = [note.trimEnd(), recognized?.trim()].filter(Boolean).join('\n\n')
  const [source, setSource] = useState(entry.source)
  const [style, setStyle] = useState(styleOf(entry))
  const [color, setColor] = useState(colorOf(entry))
  const isPage = style === 'page'
  const shape = source.rect && !source.textRegion
  const empty = pending || (isPage && !note.trim())
  const changed = style !== styleOf(entry) || color !== colorOf(entry)
  function save(value = combined) {
    if (empty) return
    const next = { ...entry, source, note: value.trim(), ...(changed ? styleFields(style, color) : {}) }
    tools.save(next)
  }
  function transfer(action: ReaderProps['onClip']) {
    if (empty) return
    const text = annotationText({ ...entry, source, note: combined })
    save()
    action(source, text)
  }
  return (
    <Dialog
      title={isPage ? '第 ' + source.page + ' 页备注' : shape ? '框选标注' : '文字标注'}
      draft={{ note, source, style, color, recognized }}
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
          onResult={setRecognized}
          onPending={setPending}
          close={() => {
            if (note !== entry.note || changed || source !== entry.source) save(note)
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
          <IconButton label="删除标注" disabled={pending || !!recognized?.trim()} onClick={tools.remove}>
            <Trash2 />
          </IconButton>
        )}
        <button className="btn" disabled={empty} onClick={() => transfer(onClip)}>
          <NotebookPen />
          存为笔记
        </button>
        {!isPage && !pending && matrixAction?.(source, annotationText({ ...entry, source, note: combined }))}
        <button className="btn" disabled={empty} onClick={() => transfer(onInsert)}>
          <FilePenLine />
          用于文稿
        </button>
        <div className="fill" />
        <button className="btn primary" disabled={empty} onClick={() => save()}>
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
        key={tools.editing.id}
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
