import { useMemo, useState } from 'react'
import type { Attachment, Draft, Project } from '../../shared/model'
import { digest } from '../attachments/files'
import { imageBytes, saveManifest } from '../backup/saveManifest'
import { manifest } from '../backup/shared'
import { pngPrefix } from '../tools/scaleFigure'
import { draftFigures } from './figures'
import { copyScope, manuscriptCopy, type CopyScope, type CopySelection } from './manuscriptCopy'

async function save(scope: CopyScope, selection: CopySelection) {
  const figures = new Map<number, Attachment>()
  const images = new Map<string, string>()
  for (const [index, figure] of await draftFigures(scope.draft)) {
    const encoded = figure.data.slice(pngPrefix.length)
    const bytes = imageBytes(encoded)
    const id = await digest(bytes)
    images.set(id, encoded)
    figures.set(index, { id, size: bytes.length, kind: 'png', name: 'figure-' + (index + 1) + '.png' })
  }
  const project = manuscriptCopy(scope, selection, figures)
  return saveManifest(
    manifest({ active: project.id, projects: [project] }, 'manuscript'),
    images,
    scope.draft.title,
  )
}

function useSelection(scope: CopyScope) {
  const [state, set] = useState<{ scope: CopyScope; selected: Set<string> }>()
  const selected = state?.scope === scope ? state.selected : new Set<string>()
  return {
    selected,
    toggle(id: string) {
      const next = new Set(selected)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      set({ scope, selected: next })
    },
    setAll(ids: string[]) {
      set({ scope, selected: new Set(ids) })
    },
  }
}
export type CopyPicker = ReturnType<typeof useSelection>

export function useManuscriptCopy(project: Project, draft: Draft, done: () => void) {
  const scope = useMemo(() => copyScope(project, draft), [project, draft])
  const pdfs = useSelection(scope)
  const runs = useSelection(scope)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  async function submit() {
    if (busy) return
    fail('')
    setBusy(true)
    try {
      if (await save(scope, { pdfs: pdfs.selected, runs: runs.selected })) done()
    } catch (e) {
      fail(e instanceof Error ? e.message : typeof e === 'string' ? e : '无法导出，请检查文稿和附件。')
    } finally {
      setBusy(false)
    }
  }
  return { scope, pdfs, runs, busy, error, submit }
}
