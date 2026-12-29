import { useCallback, useEffect, useRef, useState } from 'react'
import type { Theme } from '../../shared/model'
import { workspaceStore } from './useWorkspace'

const small = () => window.matchMedia('(max-width:1030px)').matches
const narrow = () => window.matchMedia('(max-width:760px)').matches
export function useLayout(theme: Theme) {
  const [left, setLeft] = useState(!small())
  const [right, setRight] = useState(!narrow())
  const [focus, setFocus] = useState(false)
  const [overlay, setOverlay] = useState<
    'projects' | 'preferences' | 'mcp' | 'settings' | 'search' | 'global' | 'backup' | 'capture' | 'temporary'
  >()
  const before = useRef({ left, right })
  const toggleFocus = useCallback(() => {
    if (focus) {
      setLeft(before.current.left)
      setRight(before.current.right)
    } else {
      before.current = { left, right }
      setLeft(false)
      setRight(false)
    }
    setFocus(!focus)
  }, [focus, left, right])
  const showLeft = () => {
    setFocus(false)
    setLeft(true)
    if (narrow()) setRight(false)
  }
  const showRight = () => {
    setFocus(false)
    setRight(true)
    if (small()) setLeft(false)
  }
  const after = useCallback(() => {
    if (small()) setLeft(false)
    if (narrow()) setRight(false)
    setOverlay(undefined)
  }, [])
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme:dark)')
    const sync = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
    }
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [theme])
  useEffect(() => {
    const media = ['(max-width:1030px)', '(max-width:760px)'].map((q) => matchMedia(q))
    const resize = () => {
      setFocus(false)
      setLeft(!small())
      setRight(!narrow())
    }
    media.forEach((m) => m.addEventListener('change', resize))
    return () => media.forEach((m) => m.removeEventListener('change', resize))
  }, [])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          setOverlay(e.shiftKey ? 'projects' : 'search')
        }
        if (e.key.toLowerCase() === 's') {
          e.preventDefault()
          void workspaceStore.flush()
        }
      } else if (e.key === 'Escape') {
        if (focus) toggleFocus()
        else after()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [after, focus, toggleFocus])
  return {
    left,
    right,
    setLeft,
    setRight,
    focus,
    toggleFocus,
    overlay,
    setOverlay,
    showLeft,
    showRight,
    after,
  }
}
