import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { libraryPageSizes, perPage } from './pagination'

type Props = {
  name: string
  count: number
  page: number
  jump: (index: number) => void
  size?: number
  onSizeChange?: (size: number) => void
}
export function Pager({ name, count, page, jump, size = perPage, onSizeChange }: Props) {
  const total = Math.ceil(count / size)
  if (!count || (total === 1 && !onSizeChange)) return null
  function go(n: number) {
    if (!Number.isInteger(n) || n < 1 || n > total || n === page) return
    jump((n - 1) * size)
  }
  return (
    <nav aria-label={name + '分页'} className="row lib-pager">
      {onSizeChange ? (
        <select
          className="field"
          aria-label="每页显示篇数"
          value={size}
          onChange={(event) => onSizeChange(Number(event.target.value))}
        >
          {libraryPageSizes.map((n) => (
            <option key={n} value={n}>
              每页 {n} 篇
            </option>
          ))}
        </select>
      ) : (
        <span className="muted">
          {(page - 1) * size + 1}–{Math.min(page * size, count)} / {count}
        </span>
      )}
      {total > 1 && (
        <>
          <IconButton label={name + '上一页'} disabled={page === 1} onClick={() => go(page - 1)}>
            <ChevronLeft />
          </IconButton>
          <input
            className="field inline-value"
            aria-label={name + '页码'}
            key={page}
            inputMode="numeric"
            defaultValue={page}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => {
              const n = Number(e.currentTarget.value)
              e.currentTarget.value = String(page)
              go(n)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
            }}
          />
          <span className="muted">/ {total}</span>
          <IconButton label={name + '下一页'} disabled={page === total} onClick={() => go(page + 1)}>
            <ChevronRight />
          </IconButton>
        </>
      )}
    </nav>
  )
}
