import { useLayoutEffect, useRef, useState } from 'react'
import { sameDraft } from './dialogDraft'
import { useLatest } from './useLatest'

// A venue editor may be on top of a submission form. An app close request
// must address the last opened draft first and never discard both at once.
type DraftCheck = { changed: () => boolean; confirm: () => void }
const forms = new Set<DraftCheck>()
export function guardDraftNavigation() {
  const current = Array.from(forms)
    .reverse()
    .find((form) => form.changed())
  if (!current) return false
  if (!document.documentElement.dataset.vellLocked) current.confirm()
  return true
}
function onDesktopClose(event: Event) {
  if (!event.defaultPrevented && guardDraftNavigation()) event.preventDefault()
}
function onUnload(event: BeforeUnloadEvent) {
  if (!Array.from(forms).some((form) => form.changed())) return
  event.preventDefault()
  event.returnValue = true
}
export function registerDraft(form: DraftCheck) {
  forms.add(form)
  window.addEventListener('vell-request-close', onDesktopClose)
  window.addEventListener('beforeunload', onUnload)
  return () => {
    forms.delete(form)
    if (!forms.size) {
      window.removeEventListener('vell-request-close', onDesktopClose)
      window.removeEventListener('beforeunload', onUnload)
    }
  }
}

// Only read the form on an attempted dismissal. Nothing is serialized or saved
// to the project until the owning form accepts the user's edits.
export function useDialogDraft(draft: unknown, baseline: unknown, close: () => void) {
  const [original] = useState(() => baseline ?? draft)
  const [confirm, ask] = useState(false)
  const lastField = useRef<HTMLElement | null>(null)
  const returning = useRef(false)
  const dirty = useLatest(() => draft !== undefined && !sameDraft(original, draft))
  const guarded = draft !== undefined
  useLayoutEffect(() => {
    if (guarded) return registerDraft({ changed: () => dirty.current(), confirm: () => ask(true) })
  }, [guarded, dirty])
  useLayoutEffect(() => {
    if (confirm || !returning.current) return
    returning.current = false
    const field = lastField.current
    if (field?.isConnected && !field.matches(':disabled') && !document.documentElement.dataset.vellLocked)
      field.focus({ preventScroll: true })
  }, [confirm])
  function dismiss() {
    if (confirm) return
    if (dirty.current()) ask(true)
    else close()
  }
  function resume() {
    returning.current = true
    ask(false)
  }
  return { confirm, dismiss, resume, lastField }
}
