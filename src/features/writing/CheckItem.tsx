import type { Hit } from '../workspace/shared'

export function CheckItem({ item, current, open }: { item: Hit; current?: Hit; open: () => void }) {
  return (
    <button
      type="button"
      className="list-row check-item"
      aria-current={item === current || undefined}
      data-focus={item === current ? '' : undefined}
      onClick={open}
    >
      <span className="fill cut">{item.title}</span>
      <span className="muted">{item.category}</span>
    </button>
  )
}
