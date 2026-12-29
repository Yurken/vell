import type { KeyboardEvent } from 'react'

type Key<T> = (row: T) => string
type Disabled<T> = (row: T) => boolean

// An untouched list defaults to its first available row. Never redirect an
// explicit selection to another record when it disappears or becomes blocked.
export function activeResult<T>(
  rows: readonly T[],
  current: string | undefined,
  key: Key<T>,
  disabled?: Disabled<T>,
): T | undefined {
  return rows.find((row) => (current === undefined || key(row) === current) && !disabled?.(row))
}

export function nextResult<T>(
  rows: readonly T[],
  current: string | undefined,
  step: 1 | -1,
  key: Key<T>,
  disabled?: Disabled<T>,
): T | undefined {
  const index = current === undefined ? -1 : rows.findIndex((row) => key(row) === current)
  let cursor = index < 0 && step < 0 ? 0 : index
  for (let count = 0; count < rows.length; count++) {
    cursor = (cursor + step + rows.length) % rows.length
    if (!disabled?.(rows[cursor])) return rows[cursor]
  }
}

export function resultKeyDown<T>(
  event: KeyboardEvent<HTMLInputElement>,
  rows: readonly T[],
  current: string | undefined,
  key: Key<T>,
  onMove: (row: T, index: number) => void,
  onEnter: (row: T) => void,
  disabled?: Disabled<T>,
) {
  if (
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  )
    return
  if (event.key === 'Enter') {
    event.preventDefault()
    if (event.repeat) return
    const row = activeResult(rows, current, key, disabled)
    if (row !== undefined) onEnter(row)
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const row = nextResult(rows, current, event.key === 'ArrowDown' ? 1 : -1, key, disabled)
    if (row !== undefined) onMove(row, rows.indexOf(row))
  }
}
