import { useLayoutEffect, useRef, useState } from 'react'
import type { Project, Submission } from '../../shared/model'
import { downloadText } from '../../shared/files'
import { downloadPackage } from '../tools/packages'
import { responsePreview, responseText } from './reviewState'

export type LetterOptions = { format: 'md' | 'docx'; paragraphs: boolean }
type Preview = ReturnType<typeof responsePreview>

export async function saveResponse(
  preview: Preview,
  format: LetterOptions['format'],
  approved: boolean,
  current: () => boolean,
) {
  const { content, ready, pending, round, name } = preview
  const partial = pending.length > 0
  if (!ready || (partial && !approved) || !current()) return false
  if (format === 'md') {
    await downloadText(name + '.md', responseText(content), 'text/markdown')
  } else {
    const { exportResponseWord } = await import('../word/response')
    if (!current()) return false
    const bytes = exportResponseWord(content)
    await downloadPackage('docx', bytes, name, { round, partial })
  }
  return true
}

export function useResponseExport(project: Project, entry: Submission, initial: LetterOptions) {
  const [options, setOptions] = useState(initial)
  const preview = responsePreview(entry, options.paragraphs, project)
  const [baseline, confirm] = useState(preview.key)
  const [partial, allow] = useState(false)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const current = useRef<string | null>(null)
  const inFlight = useRef(false)
  useLayoutEffect(() => {
    current.current = preview.key
    return () => {
      current.current = null
    }
  }, [preview.key])
  const changed = preview.key !== baseline
  const disabled = busy || changed || !preview.ready || (!!preview.pending.length && !partial)

  function refresh() {
    confirm(preview.key)
    allow(false)
    fail('')
  }
  function include(paragraphs: boolean) {
    if (busy || changed) return
    setOptions({ ...options, paragraphs })
    confirm(responsePreview(entry, paragraphs, project).key)
    allow(false)
    fail('')
  }
  function format(value: LetterOptions['format']) {
    setOptions({ ...options, format: value })
    fail('')
  }
  async function save() {
    if (disabled || inFlight.current) return
    inFlight.current = true
    saving(true)
    fail('')
    try {
      await saveResponse(preview, options.format, partial, () => current.current === preview.key)
    } catch {
      fail('回复信导出失败，请重试。')
    } finally {
      inFlight.current = false
      saving(false)
    }
  }
  return { preview, options, changed, refresh, include, format, partial, allow, busy, disabled, error, save }
}
