import { dismissTask } from '../../shared/taskFocus'
import { guardDraftNavigation } from '../../shared/useDialogDraft'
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
  const [expandedLeft, setExpandedLeft] = useState(false)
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
  // A narrow window only expands the full sidebar on request.
  // Focus mode and resizing never overwrite the user's preferred width.
  let sidebar = preferred
  if (focus) sidebar = 'hidden'
  else if (size !== 'wide' && !expandedLeft && preferred === 'full')
    sidebar = size === 'narrow' || split ? 'hidden' : 'compact'

  useLayoutEffect(() => {
    if (!overlay) return
    setExpandedLeft(false)
    if (narrow()) setRight(false)
  }, [overlay])

  const toggleFocus = useCallback(() => setFocus((value) => !value), [])
  const refocusToggle = useRef(false)
  const toggleLeft = () => {
    refocusToggle.current = !!document.activeElement?.matches('[data-sidebar-toggle="left"]:focus-visible')
    const next = nextMode[sidebar]
    setFocus(false)
    setPreferred(next)
    setExpandedLeft(size !== 'wide' && next === 'full')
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
    setExpandedLeft(false)
  }
  const after = useCallback(() => {
    setExpandedLeft(false)
    if (narrow()) setRight(false)
    setOverlay(undefined)
  }, [])
  useLayoutEffect(() => {
    if (!popup) return
    return () => {
      setRight(true)
      setFocus(false)
      setExpandedLeft(false)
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
      setExpandedLeft(false)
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
          if (guardDraftNavigation()) return
          setOverlay(e.shiftKey ? 'projects' : 'search')
        }
        if (e.key.toLowerCase() === 's') {
          e.preventDefault()
          void workspaceStore.flush()
        }
      } else if (e.key === 'Escape' && !e.repeat) {
        if (expandedLeft) {
          setExpandedLeft(false)
          return
        }
        if (dismissTask(document)) {
          // The same Escape must not cancel a discard confirmation we just opened.
          e.preventDefault()
          return
        }
        if (closePreview && !overlay) closePreview()
        else if (focus) toggleFocus()
        else after()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [after, focus, toggleFocus, overlay, expandedLeft, closePreview])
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
