import { useLatest } from '../../shared/useLatest'
import { useEffect, useRef } from 'react'

export function useInitialFile<T extends File | string>(
  file: T | undefined,
  read: (file: T) => Promise<void>,
) {
  const start = useLatest(read)
  const last = useRef<T | undefined>(undefined)
  useEffect(() => {
    // StrictMode replays effects. A native drag ticket can only be consumed once.
    if (file && file !== last.current) void start.current(file)
    last.current = file
  }, [file, start])
}
