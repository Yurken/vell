import { useLayoutEffect } from 'react'
import { useLatest } from './useLatest'

// An external selection is a one-use grant. Each modal may hold a separate local
// draft, so revoke every outstanding copy, even when another dialog is on top.
export function useSelectionRevocation(clear: () => void) {
  const latest = useLatest(clear)
  useLayoutEffect(() => {
    const revoke = () => latest.current()
    window.addEventListener('vell-cover', revoke)
    window.addEventListener('vell-revoke-selection', revoke)
    return () => {
      window.removeEventListener('vell-cover', revoke)
      window.removeEventListener('vell-revoke-selection', revoke)
    }
  }, [latest])
}
