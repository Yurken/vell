import {
  BookOpen,
  BookText,
  File,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  List,
  LayoutGrid,
  Link2,
  Highlighter,
  MessagesSquare,
  Minus,
  NotebookPen,
  Plus,
  Quote,
  Search,
} from 'lucide-react'
import { Tool } from './ReaderTool'
import { ReaderFindBar } from './ReaderFindBar'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { AnnotationControls } from './AnnotationControls'
import type { ReaderProps } from './shared'
import { clamp } from './shared'
import type { FindState } from './usePdfFind'
import type { AnnotationTools } from './useAnnotations'
import type { pageLayout } from './spread'

type PageProps = Pick<ReaderProps, 'page' | 'onPage'> & { count: number }

type ControlProps = PageProps & Pick<ReaderProps, 'zoom' | 'onZoom' | 'spread' | 'onSpread'> & {
  layout: ReturnType<typeof pageLayout>
}

export function ReaderControls({ page, onPage, count, zoom, onZoom, layout, spread, onSpread }: ControlProps) {
  const { previous, next, available } = layout
  return (
    <div className="rd-controls" role="group" aria-label="翻页与缩放">
      <div>
        <Tool
          icon={ChevronUp}
          label="上一页"
          disabled={!previous}
          action={() => previous && onPage(previous)}
        />
        <input
          className="rd-pagenum inline-value"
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
          <ToolbarIcon
            label={spread ? '单页阅读' : '双页阅读'}
            title={!available ? '窗口较窄，当前以单页显示' : spread ? '单页阅读' : '双页阅读'}
            disabled={!available && !spread}
            className={layout.paired ? 'on' : ''}
            onClick={() => onSpread(!spread)}
          >
            {spread ? <File /> : <BookOpen />}
          </ToolbarIcon>
        )}
        <Tool
          icon={Minus}
          label="缩小"
          disabled={zoom <= 50}
          action={() => onZoom(Math.max(50, zoom - 10))}
        />
        <ToolbarIcon
          className="rd-scale"
          label={zoom + '%'}
          title="适合窗口宽度"
          aria-keyshortcuts="Control+0 Meta+0"
          onClick={() => onZoom(100)}
        >
          {zoom}%
        </ToolbarIcon>
        <Tool
          icon={Plus}
          label="放大"
          disabled={zoom >= 300}
          action={() => onZoom(Math.min(300, zoom + 10))}
        />
      </div>
    </div>
  )
}

type Props = PageProps & Pick<ReaderProps, 'onBack' | 'backLabel' | 'onReferences'> & {
  study?: () => void
  outline?: () => void
  find: FindState
  clip: () => void
  quote: () => void
  tools: AnnotationTools
  canAnnotate: boolean
}

export function ReaderToolbar({
  page,
  onPage,
  count,
  onBack,
  backLabel,
  find,
  outline,
  clip,
  quote,
  tools,
  canAnnotate,
  study,
  onReferences,
}: Props) {
  return (
    <>
      <div className="rd-toolbar" aria-label="阅读工具">
        <Tool icon={LayoutGrid} label="页面缩略图" action={() => tools.setMode('thumbs')} />
        <div>
          {outline && <Tool icon={List} label="文献目录" action={outline} />}
          <Tool icon={Search} label="查找文内文字" action={find.open ? find.close : find.show} />
          {study && <Tool icon={BookText} label="研读文献" action={study} />}
          {onReferences && <Tool icon={Link2} label="引用位置" action={() => onReferences(page, count)} />}
          {canAnnotate && (
            <ToolbarIcon
              label="阅读备注"
              aria-pressed={tools.showList}
              className={tools.showList ? 'on' : ''}
              onClick={tools.toggleList}
            >
              <MessagesSquare />
            </ToolbarIcon>
          )}
          {canAnnotate && (
            <ToolbarIcon
              label="标注工具"
              aria-pressed={tools.tools}
              className={tools.tools ? 'on' : ''}
              onClick={() => {
                tools.close()
                tools.setTools(!tools.tools)
              }}
            >
              <Highlighter />
            </ToolbarIcon>
          )}
          <Tool icon={NotebookPen} label="摘录到笔记" action={clip} />
          <Tool
            icon={onBack ? CornerUpLeft : Quote}
            label={onBack ? (backLabel ?? '返回文稿') : '引用原文'}
            action={onBack ?? quote}
          />
        </div>
      </div>
      {tools.tools && <AnnotationControls tools={tools} />}
      {find.open && (
        <ReaderFindBar find={find} page={page} onPage={onPage} edit={canAnnotate ? tools.open : undefined} />
      )}
    </>
  )
}
