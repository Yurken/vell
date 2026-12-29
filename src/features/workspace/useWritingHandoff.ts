import { useState } from 'react'
import {
  currentDraft,
  type EditProject,
  type WebExcerpt,
  type Source,
  type Attachment,
  type Project,
  type Run,
} from '../../shared/model'
import { applyInsert, type Insert } from '../writing/shared'
import type { Assistant } from '../assistant/useAssistant'
import type { useNavigation } from './useNavigation'
import type { useLayout } from './useLayout'
import { workspaceStore as store } from './useWorkspace'
import { newNote } from './shared'

type Options = {
  project: Project
  edit: EditProject
  nav: ReturnType<typeof useNavigation>
  layout: ReturnType<typeof useLayout>
  assistant: Assistant
  notify: (message: string) => void
}
export function useWritingHandoff({ project, edit, nav, layout, assistant, notify }: Options) {
  const { go } = nav
  const [insert, setInsert] = useState<Insert>()

  const onInsertRun = (run: Run, image?: Attachment) =>
    setInsert({ text: image ? image.name.replace(/\.png$/i, '') : run.result, run, image })

  function note(text = '', source?: Source, stay = false, web?: WebExcerpt) {
    const added = newNote(text, source)
    if (web) added.web = web
    edit((p) => {
      p.notes.unshift(added)
      p.noteId = added.id
      p.noteFilter = ''
    })
    if (stay) {
      assistant.setMode('notes')
      layout.showRight()
      notify('已存为笔记')
    } else go('notes')
  }
  const onQuote = (source: Source, text?: string) => setInsert({ source, text: text ?? source.quote })
  const apply = (item: Insert, after: string) => {
    let accepted = false
    let block: string | undefined
    edit((p) => {
      accepted = applyInsert(p, item, after)
      if (accepted) block = currentDraft(p).cursor?.blockId
    })
    if (!accepted) {
      notify('目标已改变，请重新选择')
      return
    }
    setInsert(undefined)
    if (item.run && item.attachTo) {
      nav.pick({
        tab: 'write',
        draftId: item.draftId ?? project.draftId,
        passage: { blockId: item.attachTo.id, offset: 0, length: 0 },
        fromRunId: item.run.id,
        category: '文稿',
        title: item.attachTo.text,
      })
      return
    }
    go('write')
    if (!item.fromAnswer) assistant.setMode('sources')
    requestAnimationFrame(() => {
      if (!block || store.get().data?.active !== project.id || document.querySelector('dialog[open]')) return
      const el = document.getElementById(block)
      if (item.attachTo) el?.querySelector('textarea')?.focus({ preventScroll: true })
      el?.scrollIntoView({ block: 'center' })
    })
  }

  return { note, onQuote, apply, insert, setInsert, onInsertRun }
}
