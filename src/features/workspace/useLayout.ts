import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Theme } from '../../shared/model'
import { initialSidebar, type SidebarMode } from '../preferences/sidebarMode'
import { workspaceStore } from './useWorkspace'

const small = () => window.matchMedia('(max-width:1030px)').matches
const narrow = () => window.matchMedia('(max-width:760px)').matches
const screenSize = () => (narrow() ? 'narrow' : small() ? 'small' : 'wide')

const nextMode: Record<SidebarMode, SidebarMode> = { full: 'compact', compact: 'hidden', hidden: 'full' }

export function useLayout(theme: Theme, split: boolean, popup?: Window, closePreview?: () => void) {
  const [size, setSize] = useState(screenSize)
  const [preferred, setPreferred] = useState(initialSidebar)
  const [drawer, setDrawer] = useState(false)
  const [right, setRight] = useState(!narrow())
  const [focus, setFocus] = useState(false)
  const [overlay, setOverlay] = useState<
    | 'projects'
    | 'preferences'
    | 'updates'
    | 'mcp'
    | 'settings'
    | 'search'
    | 'discover'
    | 'global'
    | 'backup'
    | 'capture'
    | 'temporary'
  >()
  // A narrow window temporarily turns the full sidebar into a drawer.
  // Focus mode and resizing never overwrite the user's preferred width.
  let sidebar = preferred
  if (focus) sidebar = 'hidden'
  else if (size !== 'wide' && !drawer && preferred === 'full')
    sidebar = size === 'narrow' || split ? 'hidden' : 'compact'

  const toggleFocus = useCallback(() => setFocus((value) => !value), [])
  const refocusToggle = useRef(false)
  const toggleLeft = () => {
    refocusToggle.current = !!document.activeElement?.matches('[data-sidebar-toggle="left"]:focus-visible')
    const next = nextMode[sidebar]
    setFocus(false)
    setPreferred(next)
    setDrawer(size !== 'wide' && next === 'full')
    if (size === 'narrow' && next === 'full') setRight(false)
  }
  useLayoutEffect(() => {
    if (!refocusToggle.current) return
    refocusToggle.current = false
    document.querySelector<HTMLButtonElement>('[data-sidebar-toggle="left"]')?.focus({ preventScroll: true })
  }, [sidebar])
  const showRight = () => {
    if (popup) return popup.focus()
    setFocus(false)
    setRight(true)
    setDrawer(false)
  }
  const after = useCallback(() => {
    setDrawer(false)
    if (narrow()) setRight(false)
    setOverlay(undefined)
  }, [])
  useLayoutEffect(() => {
    if (!popup) return
    return () => {
      setRight(true)
      setFocus(false)
      setDrawer(false)
    }
  }, [popup])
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
      setSize(screenSize())
      setDrawer(false)
      setRight(!narrow())
    }
    media.forEach((m) => m.addEventListener('change', resize))
    return () => media.forEach((m) => m.removeEventListener('change', resize))
  }, [])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        document.querySelector('dialog[open], [aria-modal="true"]')
      )
        return
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          setOverlay(e.shiftKey ? 'projects' : 'search')
        }
        if (e.key.toLowerCase() === 's') {
          e.preventDefault()
          void workspaceStore.flush()
        }
      } else if (e.key === 'Escape' && !e.repeat) {
        if (closePreview && !overlay && !drawer) closePreview()
        else if (focus) toggleFocus()
        else after()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [after, focus, toggleFocus, overlay, drawer, closePreview])
  return {
    sidebar,
    left: sidebar === 'full',
    right: right && !focus && !popup,
    popup,
    narrow: size === 'narrow',
    toggleLeft,
    setRight,
    focus,
    toggleFocus,
    overlay,
    setOverlay,
    showRight,
    after,
  }
}
