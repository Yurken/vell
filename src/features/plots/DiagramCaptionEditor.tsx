import { useLayoutEffect, useRef } from 'react'
import { clamp, tones, type Diagram, type DiagramNode } from './diagram'
import { captionLayout, diagramFonts, type DiagramRoute } from './DiagramSvg'

const sheetUnits = (width: number) => (value: number) => (value * 100) / width + 'cqw'

function nodeField(node: DiagramNode, sheetWidth: number) {
  const sheetLength = sheetUnits(sheetWidth)
  const { group, lines, lineHeight, width, x, y, font: size } = captionLayout(node)
  const vertical = node.graphic?.style === 'v'
  const height = (vertical ? node.w : node.h) - (group ? y : 0) - (node.graphic ? 0 : 2)
  return {
    rows: lines.length,
    style: {
      left: sheetLength(node.x + (group ? x : x - width / 2)),
      top: sheetLength(node.y + y),
      transform: group ? undefined : vertical ? 'translateY(-50%) rotate(-90deg)' : 'translateY(-50%)',
      fontStyle: node.graphic?.style === 'i' ? 'italic' : undefined,
      width: sheetLength(width),
      maxHeight: sheetLength(height),
      fontSize: `max(${sheetLength(size)}, min(12px, ${sheetLength(height / lineHeight)}))`,
      lineHeight,
      fontWeight: node.bold ? 700 : 400,
      textAlign: group ? 'left' : 'center',
    },
  } as const
}

function edgeField({ caption }: DiagramRoute, sheetWidth: number) {
  const sheetLength = sheetUnits(sheetWidth)
  const width = Math.max(52, caption.width)
  return {
    rows: 1,
    style: {
      left: sheetLength(clamp(caption.x - width / 2, sheetWidth - width - 4, 4)),
      top: sheetLength(caption.y),
      transform: 'translateY(-50%)',
      width: sheetLength(width),
      fontSize: `max(12px, ${sheetLength(caption.font)})`,
      lineHeight: 1.18,
      textAlign: 'center',
    },
  } as const
}

type CaptionEditorProps = {
  sheetWidth: number
  target: DiagramNode | DiagramRoute
  font: Diagram['font']
  change: (value: string) => void
  finish: (cancel: boolean) => void
  blur: () => void
}

export function CaptionEditor({ sheetWidth, target, font, change, finish, blur }: CaptionEditorProps) {
  const text = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    text.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    text.current?.focus({ preventScroll: true })
    text.current?.select()
  }, [])
  const link = 'edge' in target
  const item = link ? target.edge : target
  const field = link ? edgeField(target, sheetWidth) : nodeField(target, sheetWidth)
  return (
    <textarea
      ref={text}
      className={link ? 'diagram-caption-editor diagram-edge-editor' : 'diagram-caption-editor'}
      aria-label={link ? '连线标注' : '元素文字'}
      placeholder={link ? '标注' : undefined}
      maxLength={link ? 80 : 500}
      wrap="off"
      rows={field.rows}
      value={item.label}
      style={{
        ...field.style,
        fontFamily: diagramFonts[font],
        color: link
          ? (target.edge.ink ?? tones[item.color][2])
          : target.graphic?.ink ?? (target.graphic?.kind === 'type' ? target.graphic.stroke : tones[item.color][2]),
      }}
      onChange={(e) => change(link ? e.target.value.replaceAll('\n', ' ') : e.target.value)}
      onBlur={blur}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key !== 'Escape' && (e.key !== 'Enter' || (!link && e.shiftKey))) return
        e.preventDefault()
        e.stopPropagation()
        finish(e.key === 'Escape')
      }}
    />
  )
}
