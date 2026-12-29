import type { AssistantMaterial } from '../../shared/model'
import type { MarkdownHost } from '../notes/useMarkdownEditor'
import { readerSelection } from '../reader/selectionBridge'

export type QuickSelection = { items: AssistantMaterial[]; external?: boolean }
export function selectedText(): QuickSelection | undefined {
  const el = document.activeElement
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    if (el instanceof HTMLTextAreaElement && el.dataset.capture && el.selectionEnd > el.selectionStart) {
      const text = el.value.slice(el.selectionStart, el.selectionEnd).trim()
      if (text) return { items: [{ label: el.dataset.capture, text }] }
    }
    // An input owns the selection. Never reuse a stale PDF selection behind it.
    return
  }
  if (el instanceof HTMLElement && el.isContentEditable) {
    const view = el.closest<MarkdownHost>('.nt-text')?.editorView
    if (view?.contentDOM === el && el.dataset.capture) {
      const { from, to } = view.state.selection.main
      const text = view.state.sliceDoc(from, to).trim()
      if (text) return { items: [{ label: el.dataset.capture, text }] }
    }
    return
  }
  const sources = readerSelection(window.getSelection())
  if (sources.length)
    return {
      items: sources.map((source) => ({ source, label: '第 ' + source.page + ' 页', text: source.quote })),
    }
}
export function externalText(text: unknown, enabled: boolean): QuickSelection | undefined {
  if (!enabled || typeof text !== 'string' || text.length > 8192 || !text.trim()) return
  // Match the native reader's UTF-16 limit and plain-text control characters.
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if ((code < 32 && !'\r\n\t'.includes(ch)) || (code >= 127 && code <= 159)) return
  }
  return { external: true, items: [{ label: '外部选区', text: text.trim() }] }
}
