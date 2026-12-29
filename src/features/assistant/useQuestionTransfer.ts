import { resumable } from './checkpoints'
import { useReducer, useState } from 'react'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'
import type { EditProject, Message, Prepare, Project, Source } from '../../shared/model'
import { additionalSearchItems, type Material } from './materialScope'
import { editQuestion } from '../workspace/edits'
import {
  changeQuestion,
  isIsolatedMessage,
  needsConfirmation,
  questionState,
  type QuestionState,
  type QuestionChange,
} from './questionTransfer'

export type Preparation = Parameters<Prepare>[0] & {
  resumeId?: string
  source?: Source
  reminder?: string
  keep?: Material[]
}
type Transfer = { before: QuestionState } & (
  | { kind: 'incoming'; input: Preparation }
  | { kind: 'restore' | 'clear' }
)

export function useQuestionTransfer(
  project: Project,
  edit: EditProject,
  hasAnchor: boolean,
  materials: Material[],
  enter: () => void,
  receive: (input: Preparation) => void,
  notify: (message: string) => void,
) {
  const hasScope = hasAnchor || materials.length > 0
  const state = questionState(project)
  const [next, show] = useState<Transfer>()
  const [skillSession, release] = useReducer((n: number) => n + 1, 0)
  useSelectionRevocation(() => {
    show((pending) =>
      pending?.kind === 'incoming' && pending.input.materials.some((m) => m.captureOrigin === 'external')
        ? undefined
        : pending,
    )
  })
  const pending =
    next?.before.session === state.session && next.before.projectId === state.projectId ? next : undefined

  const additions =
    pending?.kind === 'incoming' && pending.before.draft.trim() && !hasAnchor
      ? additionalSearchItems(project.id, materials, pending.input.materials)
      : undefined
  function addToDraft() {
    if (!additions || pending?.kind !== 'incoming') return
    const input = {
      ...pending.input,
      materials: additions.incoming,
      prompt: pending.before.draft,
      keep: additions.keep,
      isolated: true,
    }
    apply({ ...pending, input }, 'replace')
  }

  function setPrompt(text: string) {
    if (state.isolated && !text.trim()) {
      edit((p) => {
        p.assistantDraft = text
        delete p.assistantDraftOnly
      })
    } else edit(editQuestion(text))
  }

  function apply(transfer: Transfer, action: QuestionChange['action']) {
    const { before } = transfer
    let change: QuestionChange
    let input: Preparation | undefined
    if (action === 'replace' || action === 'pause') {
      if (transfer.kind !== 'incoming') return false
      input = transfer.input
      change = { action, prompt: input.prompt, isolated: input.isolated }
    } else {
      if (transfer.kind !== (action === 'clear' ? 'clear' : 'restore')) return false
      change = { action }
      if (action !== 'clear') input = { prompt: before.paused, materials: [] }
    }

    let saved = false
    edit((p) => {
      saved = changeQuestion(p, before, change)
    })
    show(undefined)
    if (!saved) notify('草稿已变更，请重新选择')
    else if (input) {
      if (action !== 'replace' || input.isolated) release()
      enter()
      receive(input)
      input.onAccepted?.()
    }
    return saved
  }

  function request(input: Preparation) {
    const transfer = { kind: 'incoming', before: state, input } as const
    if (needsConfirmation(state, hasScope, input.prompt)) show(transfer)
    else apply(transfer, 'replace')
  }
  function restore() {
    const transfer = { kind: 'restore', before: state } as const
    if (!needsConfirmation(state, hasScope)) return apply(transfer, 'restore')
    show(transfer)
    return false
  }
  const prepare: Prepare = (input) => request(input)
  function ask(source: Source) {
    request({ prompt: '解释这段原文，并说明适用条件。', source, materials: [] })
  }
  function retry(message: Message) {
    if (resumable(project, message))
      return request({
        prompt: message.question,
        materials: [],
        resumeId: message.id,
        reminder: '已载入操作进度，确认问题后继续未完成的部分。',
      })
    if (message.unsent) return request({ prompt: message.question, materials: [], isolated: true })
    request({
      prompt: message.question,
      materials: [],
      isolated: isIsolatedMessage(message) || message.sessionId !== state.session,
      reminder:
        message.materialLabels?.length || message.source
          ? '已填回问题，请重新选择本次资料'
          : '已填回问题，可修改后发送',
    })
  }
  return {
    ask,
    skillSession,
    retry,
    prepare,
    setPrompt,
    transfer: {
      pending,
      addition: additions && {
        count: additions.incoming.length,
        updated: additions.updated,
        add: addToDraft,
      },
      restore,
      paused: state.paused,
      clear: () => show({ kind: 'clear', before: state }),
      cancel: () => show(undefined),
      accept: (action: QuestionChange['action']) => pending && apply(pending, action),
    },
  }
}
