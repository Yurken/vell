import { ChevronDown, ChevronUp, Minus, Plus, Search, X } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { usePdfFind } from '../reader/usePdfFind'

type Props = {
  page: number
  zoom: number
  total: number
  move: (n: number) => void
  setZoom: (n: number) => void
  find: ReturnType<typeof usePdfFind>
}
export function PreviewToolbar({ page, zoom, total, move, setZoom, find }: Props) {
  return (
    <>
      <div className="rd-toolbar">
        <div>
          <IconButton label="上一页" disabled={page === 1} onClick={() => move(page - 1)}>
            <ChevronUp />
          </IconButton>
          <input
            className="rd-pagenum inline-value"
            inputMode="numeric"
            aria-label="页码"
            key={page}
            defaultValue={page}
            style={{ width: Math.max(32, String(total).length * 8 + 13) }}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              const value = Number(e.currentTarget.value)
              e.currentTarget.value = String(page)
              if (value > 0) move(value)
            }}
          />
          <span className="rd-count">/ {total}</span>
          <IconButton label="下一页" disabled={page === total} onClick={() => move(page + 1)}>
            <ChevronDown />
          </IconButton>
        </div>
        <div>
          <IconButton label="缩小" disabled={zoom <= 50} onClick={() => setZoom(Math.max(50, zoom - 10))}>
            <Minus />
          </IconButton>
          <button
            className="rd-scale"
            title="适合窗口宽度"
            onClick={() => setZoom(100)}
          >
            {zoom}%
          </button>
          <IconButton label="放大" disabled={zoom >= 300} onClick={() => setZoom(Math.min(300, zoom + 10))}>
            <Plus />
          </IconButton>
        </div>
        <div>
          <IconButton label="查找文内文字" onClick={find.open ? find.close : find.show}>
            <Search />
          </IconButton>
        </div>
      </div>
      {find.open && (
        <div className="rd-find">
          <input
            ref={find.input}
            type="search"
            aria-label="查找原文"
            placeholder="查找原文"
            value={find.query}
            onChange={(e) => find.change(e.target.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter') find.step(e.shiftKey ? -1 : 1)
            }}
          />
          <span role="status">{find.status}</span>
          <IconButton label="上一处" disabled={!find.match} onClick={() => find.step(-1)}>
            <ChevronUp />
          </IconButton>
          <IconButton label="下一处" disabled={!find.match} onClick={() => find.step(1)}>
            <ChevronDown />
          </IconButton>
          <IconButton label="关闭查找" onClick={find.close}>
            <X />
          </IconButton>
        </div>
      )}
    </>
  )
}
