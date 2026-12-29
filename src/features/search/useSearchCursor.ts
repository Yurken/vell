import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { resultKeyDown } from '../../shared/resultNavigation'

type Position = { current?: string; top: number; staleCurrent?: boolean }

export function useSearchCursor<T>(
  rows: readonly T[],
  initial: Position | undefined,
  key: (row: T) => string,
  disabled: (row: T) => boolean,
  pending: boolean,
) {
  const listId = useId()
  const rowId = (index: number) => listId + '-row-' + index
  const list = useRef<HTMLDivElement>(null)
  const restore = useRef(initial?.top ?? 0)
  // null means a previously visited passage failed revalidation. Undefined
  // means a fresh search, where Enter may open the first available result.
  const [cursor, setCursor] = useState(initial?.staleCurrent ? null : initial?.current)
  const current = cursor ?? undefined
  const activeIndex =
    current === undefined ? -1 : rows.findIndex((row) => key(row) === current && !disabled(row))
  const invalid = cursor !== undefined && activeIndex < 0 && !pending && !!rows.length

  useLayoutEffect(() => {
    const container = list.current
    if (!container) return
    if (restore.current) {
      container.scrollTop = restore.current
      if (Math.abs(container.scrollTop - restore.current) < 1 || (!pending && activeIndex >= 0))
        restore.current = 0
    }
    if (activeIndex < 0 || restore.current) return
    const row = container.children[activeIndex]
    if (!row) return
    const bounds = container.getBoundingClientRect()
    const item = row.getBoundingClientRect()
    if (item.top >= bounds.bottom || item.bottom <= bounds.top) row.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, rows.length, pending])

  function resetCursor() {
    restore.current = 0
    if (list.current) list.current.scrollTop = 0
    setCursor(undefined)
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>, visit: (row: T) => void) {
    resultKeyDown(
      event,
      rows,
      current,
      key,
      (row, index) => {
        restore.current = 0
        setCursor(key(row))
        // Expanded excerpts can be taller than the viewport. Keep the actual
        // opening action in view without moving focus out of the search field.
        const target = list.current?.children[index]?.querySelector('.list-row')
        target?.scrollIntoView({ block: 'nearest' })
      },
      (row) => {
        if (cursor !== null) visit(row)
      },
      disabled,
    )
  }
  const inputProps = {
    'aria-controls': listId,
    'aria-activedescendant': activeIndex >= 0 ? rowId(activeIndex) : undefined,
  }
  return {
    list,
    listId,
    rowId,
    inputProps,
    current,
    activeIndex,
    invalid,
    staleCurrent: cursor === null,
    resetCursor,
    navigate,
  }
}
