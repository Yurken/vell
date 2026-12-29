import { useEffect, useState } from 'react'
import { useLatest } from '../../shared/useLatest'
import type { Source } from '../../shared/model'
import { appendExcerpt, type Excerpt } from './excerpts'
import type { Destination } from './retain'
import { useTemporaryFile } from './useTemporaryFile'

export function useTemporaryReading(
  initial: File | string | undefined,
  dest: Destination,
  close: () => void,
) {
  const [items, update] = useState<Excerpt[]>([])
  const [translation, translate] = useState<Source>()
  const [ocr, recognize] = useState<Source>()
  const [pending, ask] = useState<{ file?: File | string }>()
  const dirty = !!(items.length || translation || ocr)
  function intercept(file?: File | string) {
    if (!dirty) return false
    if (!pending && !document.documentElement.dataset.vellLocked) ask({ file })
    return true
  }
  const files = useTemporaryFile(initial, dest, close, intercept)
  const guard = useLatest(intercept)
  const protect = dirty || files.saving
  useEffect(() => {
    if (!protect) return
    function desktop(e: Event) {
      if (e.defaultPrevented) return
      e.preventDefault()
      if (!files.saving) guard.current()
    }
    function unload(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('vell-request-close', desktop)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('vell-request-close', desktop)
      window.removeEventListener('beforeunload', unload)
    }
  }, [protect, files.saving, guard])
  function discard() {
    if (!pending || files.saving) return
    update([])
    translate(undefined)
    recognize(undefined)
    ask(undefined)
    if (pending.file) void files.choose(pending.file, true)
    else close()
  }
  return {
    ...files,
    items,
    translation,
    translate,
    ocr,
    recognize,
    pending,
    discard,
    cancel: () => ask(undefined),
    add: (entry: Excerpt) => update((entries) => appendExcerpt(entries, entry)),
    requestClose: () => {
      if (!files.saving && !intercept()) close()
    },
  }
}
export type TemporaryReading = ReturnType<typeof useTemporaryReading>
