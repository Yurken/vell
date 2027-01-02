import { guardDraftNavigation } from '../../shared/useDialogDraft'
import { useEffect } from 'react'
import { currentDraft, paperTab, type Project, type Tab } from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import { label } from './find'
import type { useNavigation } from './useNavigation'

// Name the main landmark after the current document. Sidebar links keep their module names.
export function pageTitle(p: Project, tab: Tab) {
  if (tab === 'notes') {
    const note = p.notes.find((n) => n.id === p.noteId) ?? p.notes.find((n) => n.pinned) ?? p.notes[0]
    if (note) return note.title?.trim() || note.fileName?.trim() || noteTitle(note)
  }
  if (tab === 'mindmap') {
    const map = p.mindMaps?.find((m) => m.id === p.mindMapId) ?? p.mindMaps?.[0]
    if (map) return map.nodes[0].topic.trim().replace(/\s+/g, ' ') || '未命名导图'
  }
  if (tab === 'plots') {
    const plot = p.plots?.find((item) => item.id === p.plotId) ?? p.plots?.[0]
    if (plot?.name.trim()) return plot.name.trim()
  }
  if (tab === 'submission') {
    const item = p.submissions.find((s) => s.id === p.review?.submissionId) ?? p.submissions[0]
    if (item?.venue.trim()) return item.venue.trim()
  }
  if (tab === 'write') return currentDraft(p).title.trim() || '未命名文稿'
  if (tab.startsWith('pdf:')) {
    const paper = p.papers.find((f) => paperTab(f.id) === tab)
    return paper?.title.trim() || paper?.fileName || '文献'
  }
  return label(p, tab)
}

export function usePageNavigation(project: Project, nav: ReturnType<typeof useNavigation>) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || document.querySelector('dialog[open],[aria-modal="true"]'))
        return
      if (e.target instanceof Element && e.target.closest('.task-panel')) return
      const ctrl = e.ctrlKey && !e.altKey && !e.metaKey
      const cmd = e.metaKey && !e.altKey && !e.ctrlKey
      const bracket = e.code === 'BracketLeft' ? -1 : e.code === 'BracketRight' ? 1 : 0
      let cycle = 0
      if (ctrl && e.key === 'Tab') cycle = e.shiftKey ? -1 : 1
      else if (ctrl && !e.shiftKey && e.key === 'PageUp') cycle = -1
      else if (ctrl && !e.shiftKey && e.key === 'PageDown') cycle = 1
      else if (cmd && e.shiftKey) cycle = bracket
      if (cycle) {
        e.preventDefault()
        if (guardDraftNavigation()) return
        const { tabs: order, view } = project
        const next = order[(order.indexOf(view) + cycle + order.length) % order.length]
        if (next && next !== view) nav.activate(next)
        return
      }
      if (e.shiftKey) return
      const alt = e.altKey && !e.ctrlKey && !e.metaKey
      // Option+arrow and Alt+arrow belong to the text editor or native control.
      if (alt && e.target instanceof Element && e.target.closest('textarea,input,select,[contenteditable]'))
        return
      const step = cmd ? bracket : alt && e.key === 'ArrowLeft' ? -1 : alt && e.key === 'ArrowRight' ? 1 : 0
      if (!step) return
      e.preventDefault()
      if (guardDraftNavigation()) return
      if (step < 0 && nav.back) nav.goBack()
      if (step > 0 && nav.forward) nav.goForward()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [project, nav])
}
