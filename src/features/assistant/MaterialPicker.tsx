import { useMemo, useState } from 'react'
import type { Run } from '../../shared/model'
import type { Material } from './materialScope'
import { shorten } from './shared'
import { filterPicker, pickerOptions, pickerRows } from './materialPickerRows'
import { useMaterialCursor } from './useMaterialCursor'

type Props = {
  items: Material[]
  runs: Run[]
  selected: Material[]
  issues: Map<string, string>
  toggle: (item: Material) => void
  shown: boolean
}
export function MaterialPicker({ items, runs, selected, issues, toggle, shown }: Props) {
  const [query, search] = useState('')
  const choices = useMemo(() => pickerOptions(items, runs), [items, runs])
  const filtered = useMemo(() => filterPicker(choices, query), [choices, query])
  const rows = useMemo(() => pickerRows(filtered, selected, issues), [filtered, selected, issues])
  const cursor = useMaterialCursor(shown, rows, toggle)
  if (!shown) return null
  return (
    <>
      <input
        className="field"
        type="search"
        data-focus
        aria-label="查找项目资料"
        placeholder="查找笔记、实验、文稿、书目或审稿意见"
        value={query}
        ref={cursor.search}
        aria-controls={cursor.listId}
        aria-activedescendant={cursor.activeIndex >= 0 ? cursor.optionId(cursor.activeIndex) : undefined}
        onFocus={cursor.typing}
        onKeyDown={cursor.keyDown}
        onChange={(e) => {
          cursor.reset()
          search(e.target.value)
        }}
      />
      <div className="scroller results" id={cursor.listId} ref={cursor.list} onScroll={cursor.remember}>
        {!rows.length && <p className="muted">{items.length ? '没有匹配的资料' : '当前项目暂无可选资料'}</p>}
        {rows.map((row, index) => (
          <label
            className="list-row material-option"
            key={row.item.id}
            aria-current={index === cursor.activeIndex ? 'location' : undefined}
            style={index === cursor.activeIndex ? { background: 'var(--chosen)' } : undefined}
          >
            <input
              type="checkbox"
              id={cursor.optionId(index)}
              aria-label={row.label}
              checked={row.checked}
              disabled={row.disabled}
              onFocus={() => cursor.point(row)}
              onChange={() => {
                cursor.point(row)
                toggle(row.toggle)
              }}
            />
            <span className="fill">
              <span className="cut">
                {row.label}
                {row.stale && ' · 已变更'}
              </span>
              <span className="muted cut">{shorten(row.item.text, 240)}</span>
            </span>
          </label>
        ))}
      </div>
    </>
  )
}
