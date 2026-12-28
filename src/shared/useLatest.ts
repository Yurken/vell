import { useLayoutEffect, useRef } from 'react'

// Parent callbacks can change while the worker is still drawing. Updating the
// callback must not cancel and restart the expensive PDF render or search.
export function useLatest<T>(value: T) {
  const ref = useRef(value)
  useLayoutEffect(() => {
    ref.current = value
  }, [value])
  return ref
}
