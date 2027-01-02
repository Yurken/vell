import { useState } from 'react'
import { ImagePlus, Strikethrough, Underline } from 'lucide-react'
import type { TextStyle } from './markup'
import type { Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import type { ReaderProps } from './shared'
import type { useTextSelection } from './useReaderSelection'
import type { AnnotationTools } from './useAnnotations'
import { readingMaterial } from './study'

type Selection = ReturnType<typeof useTextSelection>
type Props = {
  translate?: (sources: Source[]) => void
  selection: Selection
  reader: ReaderProps
  tools: AnnotationTools
  fallback?: Source | null
  onMissing: () => void
}
export function useSelectionActions({ selection, reader, tools, fallback, onMissing, translate }: Props) {
  const { selected, clearSelection } = selection
  const [premise, setPremise] = useState<Source>()
  const [choice, setChoice] = useState<{ sources: Source[]; action: (s: Source) => void }>()
  const { onClip, onInsert, onMore, onAsk, prepare, title } = reader
  function apply(action: (source: Source) => void, multiple?: (sources: Source[]) => void) {
    const sources = selected?.sources ?? (fallback ? [fallback] : [])
    if (!sources.length) return onMissing()
    clearSelection()
    if (sources.length === 1) action(sources[0])
    else if (multiple) multiple(sources)
    else setChoice({ sources, action })
  }
  const clip = () =>
    apply(onClip, (sources) => {
      for (const source of [...sources].reverse()) onClip(source)
    })
  const quote = () => {
    if (reader.split && !selected?.sources.length && !fallback) {
      onInsert({ paperId: reader.paperId, page: reader.page, quote: '' })
      return
    }
    apply(onInsert)
  }
  function paint(style: TextStyle) {
    if (!selected) return
    clearSelection()
    tools.paint(selected.sources, style)
  }
  const ask = () =>
    apply(
      onAsk,
      prepare
        ? (sources) =>
            prepare({
              prompt: '解释这段跨页原文，并标明依据所在的 PDF 页码。',
              materials: sources.map((source) => readingMaterial(title ?? '', source)),
            })
        : undefined,
    )
  const actions = choice ? (
    <TaskPanel placement="top" title="选择原文" onClose={() => setChoice(undefined)}>
      <div className="rd-fragments">
        {choice.sources.map((source) => (
          <button
            key={source.page}
            onClick={() => {
              setChoice(undefined)
              choice.action(source)
            }}
          >
            <span className="muted">第 {source.page} 页</span>
            <span>{source.quote}</span>
          </button>
        ))}
      </div>
    </TaskPanel>
  ) : (
    selected && (
      <div
        className="rd-selection"
        role="group"
        aria-label="选区操作"
        onMouseDown={(event) => event.preventDefault()}
      >
        <button type="button" onClick={clip}>
          {selected.sources.length > 1 ? '按页摘录' : '摘录'}
        </button>
        {reader.premiseAction && selected.sources.length === 1 && (
          <button type="button" onClick={() => apply(setPremise)}>
            关联前提
          </button>
        )}
        {translate && (
          <button type="button" onClick={() => apply((source) => translate([source]), translate)}>
            原位翻译
          </button>
        )}
        {reader.onAnnotations && (
          <>
            <button
              type="button"
              data-ink={tools.color}
              className="rd-highlight"
              onClick={() => paint('highlight')}
            >
              高亮
            </button>
            <button type="button" title="下划线" aria-label="下划线" onClick={() => paint('underline')}>
              <Underline size={15} />
            </button>
            <button type="button" title="删除线" aria-label="删除线" onClick={() => paint('strike')}>
              <Strikethrough size={15} />
            </button>
            <button type="button" onClick={() => apply((s) => tools.open(s))}>
              备注
            </button>
            <button
              type="button"
              title="关联图表"
              aria-label="关联图表"
              onClick={() => apply(tools.beginFigure)}
            >
              <ImagePlus />
            </button>
          </>
        )}
        <button type="button" onClick={ask}>
          解读选区
        </button>
        <button type="button" onClick={quote}>
          用于文稿
        </button>
        {onMore && (
          <button type="button" aria-label="更多选区操作" onClick={() => apply(onMore)}>
            更多
          </button>
        )}
      </div>
    )
  )
  const premiseRow = premise && reader.premiseAction?.(premise, () => setPremise(undefined))
  return { actions, quote, clip, premiseRow }
}
