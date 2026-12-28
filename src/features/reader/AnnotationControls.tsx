import { Circle, Highlighter, Images, Scan, Square, Strikethrough, Underline, Undo2, X } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { labels, colors, type InkColor, type Shape, type MarkStyle } from './markup'
import type { AnnotationTools } from './useAnnotations'

const shapes = ['area', 'rectangle', 'ellipse'] as const
const textStyles = ['highlight', 'underline', 'strike'] as const
const icons = {
  area: Scan,
  rectangle: Square,
  ellipse: Circle,
  highlight: Highlighter,
  underline: Underline,
  strike: Strikethrough,
}

export function StyleChoices({
  value,
  onChange,
}: {
  value: MarkStyle
  onChange: (value: MarkStyle) => void
}) {
  if (value === 'page') return null
  const styles = shapes.includes(value as Shape) ? shapes : textStyles
  return (
    <div className="rd-shapes" role="group" aria-label="标注样式">
      {styles.map((style) => {
        const Icon = icons[style]
        return (
          <IconButton
            key={style}
            label={labels[style]}
            aria-pressed={value === style}
            className={value === style ? 'on' : ''}
            onClick={() => onChange(style)}
          >
            <Icon />
          </IconButton>
        )
      })}
    </div>
  )
}

export function InkChoices({ value, onChange }: { value: InkColor; onChange: (value: InkColor) => void }) {
  return (
    <div className="rd-colors" role="group" aria-label="标注颜色">
      {(Object.keys(colors) as InkColor[]).map((ink) => (
        <button
          type="button"
          key={ink}
          data-ink={ink}
          title={colors[ink]}
          aria-label={colors[ink]}
          aria-pressed={value === ink}
          onClick={() => onChange(ink)}
        >
          <i />
        </button>
      ))}
    </div>
  )
}

export function AnnotationControls({ tools }: { tools: AnnotationTools }) {
  if (tools.caption)
    return (
      <div className="rd-tools row">
        <span>在第 {tools.caption.page} 页框选图表</span>
        <span className="muted fill cut" title={tools.caption.quote}>
          {tools.caption.quote}
        </span>
        <IconButton label="取消框选" onClick={tools.close}>
          <X />
        </IconButton>
      </div>
    )
  return (
    <div className="rd-tools row">
      <div className="rd-shapes">
        {shapes.map((shape) => {
          const Icon = icons[shape]
          const drawing = tools.mode === 'draw' && tools.shape === shape
          return (
            <button
              key={shape}
              type="button"
              className={drawing ? 'btn primary' : 'ghost'}
              aria-label={labels[shape]}
              title={labels[shape]}
              aria-pressed={drawing}
              onClick={() => tools.draw(shape)}
            >
              <Icon />
              <span>{labels[shape]}</span>
            </button>
          )
        })}
      </div>
      <InkChoices value={tools.color} onChange={tools.setColor} />
      <button
        type="button"
        className="ghost rd-figures-button"
        aria-label="图表目录"
        title="图表目录"
        onClick={() => tools.setMode('figures')}
      >
        <Images />
        <span>图表目录</span>
      </button>
      <div className="fill" />
      <IconButton label="撤销标注" disabled={!tools.canUndo} onClick={tools.undo}>
        <Undo2 />
      </IconButton>
      <IconButton
        label="关闭标注工具"
        onClick={() => {
          tools.close()
          tools.setTools(false)
        }}
      >
        <X />
      </IconButton>
    </div>
  )
}
