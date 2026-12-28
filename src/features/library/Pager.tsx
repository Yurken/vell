import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { perPage } from './pagination'

type Props = { name: string; count: number; page: number; jump: (index: number) => void }
export function Pager({ name, count, page, jump }: Props) {
  const total = Math.ceil(count / perPage)
  if (total <= 1) return null
  function go(n: number) {
    if (!Number.isInteger(n) || n < 1 || n > total || n === page) return
    jump((n - 1) * perPage)
  }
  return (
    <nav aria-label={name + '分页'} className="row lib-pager">
      <span className="muted">
        {(page - 1) * perPage + 1}–{Math.min(page * perPage, count)} / {count}
      </span>
      <IconButton label={name + '上一页'} disabled={page === 1} onClick={() => go(page - 1)}>
        <ChevronLeft />
      </IconButton>
      <input
        className="field"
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
    </nav>
  )
}
