import { OcrPanel } from './OcrPanel'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useState } from 'react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Workflow, Ellipsis, FilePenLine, Link2, NotebookPen, Trash2 } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import { AreaPreview } from './AreaPreview'
import type { AnnotationTools } from './useAnnotations'
import type { PdfAnnotation, ReaderProps, TextMap } from './shared'
import { InkChoices, StyleChoices } from './AnnotationControls'
import { colorOf, styleFields, styleOf } from './markup'
import { CaptionPicker } from './CaptionPicker'
import { annotationExcerpt } from './annotationExcerpt'
import { anchorKey } from './annotations'

type Context = Pick<ReaderProps, 'onClip' | 'onInsert' | 'onUses' | 'onMore' | 'prepare' | 'matrixAction'> & {
  pdf: PDFDocumentProxy
  diagram?: (source: PdfAnnotation['source']) => void
  tools: AnnotationTools
  map?: TextMap
}
function AnnotationEditor({
  tools,
  pdf,
  prepare,
  matrixAction,
  diagram,
  entry,
  map,
  onClip,
  onInsert,
  onUses,
  onMore,
}: Context & { entry: PdfAnnotation }) {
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
  const { saved } = tools
  const dirty = changed || note !== entry.note || (saved && anchorKey(source) !== anchorKey(saved.source))
  const needsSave = dirty || !!recognized?.trim()
  const link = annotationExcerpt({ ...entry, source, note: combined })
  function save(value = combined) {
    if (empty) return
    const next = { ...entry, source, note: value.trim(), ...(changed ? styleFields(style, color) : {}) }
    tools.save(next)
  }
  function transfer(action: ReaderProps['onClip']) {
    if (empty) return
    save()
    action(source, link.text, link)
  }
  function finish() {
    if (needsSave) save()
    else tools.close()
  }
  return (
    <TaskPanel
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
        {shape && diagram && (
          <ToolbarIcon
            label="架构图解"
            disabled={pending}
            onClick={() => {
              finish()
              diagram(source)
            }}
          >
            <Workflow />
          </ToolbarIcon>
        )}
        {shape && onMore && (
          <ToolbarIcon
            label="更多选区操作"
            title={needsSave ? '保存并处理选区' : undefined}
            disabled={pending}
            onClick={() => {
              finish()
              onMore(source)
            }}
          >
            <Ellipsis />
          </ToolbarIcon>
        )}
        {saved && onUses && (
          <>
            <div className="fill" />
            <button
              className="ghost"
              type="button"
              disabled={empty}
              onClick={() => {
                finish()
                onUses(source.paperId, entry.id)
              }}
            >
              <Link2 />
              {needsSave ? '保存并查看引用' : '查看引用'}
            </button>
          </>
        )}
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
        {saved && (
          <IconButton label="删除标注" disabled={pending || !!recognized?.trim()} onClick={tools.remove}>
            <Trash2 />
          </IconButton>
        )}
        <button className="btn" disabled={empty} onClick={() => transfer(onClip)}>
          <NotebookPen />
          存为笔记
        </button>
        {!isPage && !pending && matrixAction?.(source, link.text)}
        <button className="btn" disabled={empty} onClick={() => transfer(onInsert)}>
          <FilePenLine />
          用于文稿
        </button>
        <div className="fill" />
        <button className="btn primary" disabled={empty} onClick={() => save()}>
          保存标注
        </button>
      </div>
    </TaskPanel>
  )
}

export function AnnotationDialogs(props: Context) {
  const entry = props.tools.editing
  return entry ? <AnnotationEditor key={entry.id} {...props} entry={entry} /> : null
}
