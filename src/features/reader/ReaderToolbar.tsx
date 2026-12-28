import {
  BookOpen,
  BookText,
  File,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  List,
  LayoutGrid,
  Highlighter,
  Scan,
  Undo2,
  Minus,
  NotebookPen,
  Plus,
  Quote,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { ReaderProps } from './shared'
import { clamp } from './shared'
import type { FindState } from './usePdfFind'
import type { AnnotationTools } from './useAnnotations'
import type { pageLayout } from './spread'

function Tool({
  icon: Icon,
  label,
  disabled,
  action,
}: {
  icon: LucideIcon
  label: string
  disabled?: boolean
  action: () => void
}) {
  return (
    <IconButton
      label={label}
      disabled={disabled}
      onClick={action}
      onMouseDown={(event) => event.preventDefault()}
      type="button"
    >
      <Icon size={16} strokeWidth={1.7} aria-hidden />
    </IconButton>
  )
}

type Props = Pick<
  ReaderProps,
  'page' | 'zoom' | 'onPage' | 'onZoom' | 'onBack' | 'backLabel' | 'spread' | 'onSpread'
> & {
  layout: ReturnType<typeof pageLayout>
  study?: () => void
  count: number
  outline?: () => void
  find: FindState
  clip: () => void
  quote: () => void
  tools: AnnotationTools
  canAnnotate: boolean
}

export function ReaderToolbar({
  page,
  zoom,
  onPage,
  onZoom,
  count,
  onBack,
  backLabel,
  find,
  outline,
  clip,
  quote,
  tools,
  canAnnotate,
  layout,
  spread,
  onSpread,
  study,
}: Props) {
  const { previous, next, available } = layout
  return (
    <>
      <div className="rd-toolbar" aria-label="阅读工具">
        <div>
          <Tool icon={LayoutGrid} label="页面缩略图" action={() => tools.setMode('thumbs')} />
          <Tool
            icon={ChevronUp}
            label="上一页"
            disabled={!previous}
            action={() => previous && onPage(previous)}
          />
          <input
            className="rd-pagenum"
            aria-label="页码"
            inputMode="numeric"
            key={page}
            style={{ width: Math.max(32, String(count).length * 8 + 13) }}
            defaultValue={page}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') event.currentTarget.value = String(page)
              if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
            }}
            onBlur={(event) => {
              const n = Number(event.currentTarget.value)
              event.currentTarget.value = String(page)
              if (Number.isInteger(n) && n > 0 && n !== page) onPage(clamp(n, 1, count))
            }}
          />
          <span className="rd-count">/ {count}</span>
          <Tool icon={ChevronDown} label="下一页" disabled={!next} action={() => next && onPage(next)} />
        </div>
        <div>
          {onSpread && count > 1 && (
            <IconButton
              label={spread ? '单页阅读' : '双页阅读'}
              title={!available ? '窗口较窄，当前以单页显示' : spread ? '单页阅读' : '双页阅读'}
              disabled={!available && !spread}
              className={layout.paired ? 'on' : ''}
              onClick={() => onSpread(!spread)}
            >
              {spread ? <File /> : <BookOpen />}
            </IconButton>
          )}
          <Tool
            icon={Minus}
            label="缩小"
            disabled={zoom <= 50}
            action={() => onZoom(Math.max(50, zoom - 10))}
          />
          <button className="rd-scale" type="button" title="适合窗口宽度" onClick={() => onZoom(100)}>
            {zoom}%
          </button>
          <Tool
            icon={Plus}
            label="放大"
            disabled={zoom >= 300}
            action={() => onZoom(Math.min(300, zoom + 10))}
          />
        </div>
        <div>
          {outline && <Tool icon={List} label="文献目录" action={outline} />}
          <Tool icon={Search} label="查找文内文字" action={find.open ? find.close : find.show} />
          {study && <Tool icon={BookText} label="研读文献" action={study} />}
          {canAnnotate && (
            <IconButton
              label="标注工具"
              aria-pressed={tools.tools}
              className={tools.tools ? 'on' : ''}
              onClick={() => {
                tools.close()
                tools.setTools(!tools.tools)
              }}
            >
              <Highlighter />
            </IconButton>
          )}
          <span className="rd-clip">
            <Tool icon={NotebookPen} label="摘录到笔记" action={clip} />
          </span>
          <button
            type="button"
            className={onBack ? 'btn primary' : 'btn'}
            title={onBack ? (backLabel ?? '返回文稿') : '引用原文'}
            aria-label={onBack ? (backLabel ?? '返回文稿') : '引用原文'}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onBack ?? quote}
          >
            {onBack ? <CornerUpLeft size={15} aria-hidden /> : <Quote size={15} aria-hidden />}
            <span>{onBack ? (backLabel ?? '返回文稿') : '引用原文'}</span>
          </button>
        </div>
      </div>
      {tools.tools && (
        <div className="rd-tools row">
          <button
            className={tools.mode === 'draw' ? 'btn primary' : 'ghost'}
            aria-pressed={tools.mode === 'draw'}
            onClick={() => tools.setMode(tools.mode === 'draw' ? undefined : 'draw')}
          >
            <Scan />
            框选
          </button>
          <button className="ghost" onClick={() => tools.setMode('list')}>
            文献标注 · {tools.annotations.length}
          </button>
          <div className="fill" />
          <Tool icon={Undo2} label="撤销标注" disabled={!tools.canUndo} action={tools.undo} />
          <Tool
            icon={X}
            label="关闭标注工具"
            action={() => {
              tools.close()
              tools.setTools(false)
            }}
          />
        </div>
      )}
      {find.open && (
        <div className="rd-find" role="search">
          <input
            type="search"
            ref={find.input}
            value={find.query}
            placeholder="在文献中查找"
            aria-label="在文献中查找"
            onChange={(event) => find.change(event.target.value)}
            onKeyDown={(event) => {
              if (!event.nativeEvent.isComposing && event.key === 'Enter') {
                event.preventDefault()
                find.step(event.shiftKey ? -1 : 1)
              }
            }}
          />
          <span role="status">
            {find.status}
            {find.failed > 0 ? ' · ' + find.failed + ' 页无法检索' : ''}
          </span>
          {find.partner && (
            <button
              type="button"
              className="ghost"
              onClick={() => find.partner && onPage(find.partner.page)}
              aria-label={'查看跨页匹配 · 第 ' + find.partner.page + ' 页'}
            >
              第 {find.partner.page} 页
            </button>
          )}
          <Tool icon={ChevronUp} label="上一处" disabled={!find.match} action={() => find.step(-1)} />
          <Tool icon={ChevronDown} label="下一处" disabled={!find.match} action={() => find.step(1)} />
          <Tool icon={X} label="关闭查找" action={find.close} />
        </div>
      )}
    </>
  )
}
