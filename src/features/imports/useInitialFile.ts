import { useLatest } from '../../shared/useLatest'
import { useEffect } from 'react'

export function useInitialFile(file: File | undefined, read: (file: File) => Promise<void>) {
  const start = useLatest(read)
  useEffect(() => {
    if (file) void start.current(file)
  }, [file, start])
}
