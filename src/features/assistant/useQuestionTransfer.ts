import { useReducer, useState } from 'react'
import type { EditProject, Message, Project } from '../../shared/model'
import { editQuestion } from '../workspace/edits'
import {
  changeQuestion,
  isIsolatedMessage,
  needsConfirmation,
  questionState,
  type QuestionState,
  type QuestionChange,
} from './questionTransfer'

// A manually reused instruction is always plain text, never a grant.
type Preparation = { prompt: string; isolated?: boolean; reminder?: string; releaseSkill?: boolean }
type Transfer = { before: QuestionState } & (
  | { kind: 'incoming'; input: Preparation }
  | { kind: 'restore' | 'clear' }
)

export function useQuestionTransfer(
  project: Project,
  edit: EditProject,
  hasScope: boolean,
  enter: () => void,
  notify: (message: string) => void,
) {
  const state = questionState(project)
  const [next, show] = useState<Transfer>()
  const [skillSession, release] = useReducer((n: number) => n + 1, 0)
  const pending =
    next?.before.session === state.session && next.before.projectId === state.projectId ? next : undefined

  function setPrompt(text: string) {
    edit(editQuestion(text, hasScope))
  }

  function restoreScope() {
    if (hasScope || pending || !state.isolated) return
    edit((p) => {
      if (p.sessionId === state.session && p.assistantDraft === state.draft) delete p.assistantDraftOnly
    })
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
      if (action !== 'clear') input = { prompt: before.paused }
    }

    let saved = false
    edit((p) => {
      saved = changeQuestion(p, before, change)
    })
    show(undefined)
    if (!saved) notify('草稿已变更，请重新选择')
    else if (input) {
      if (action !== 'replace' || input.isolated || input.releaseSkill) release()
      enter()
      if (input.reminder) notify(input.reminder)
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
  function retry(message: Message) {
    if (message.unsent) return request({ prompt: message.question, isolated: true })
    request({
      prompt: message.question,
      isolated: isIsolatedMessage(message) || message.sessionId !== state.session,
      reminder:
        message.materialLabels?.length || message.source
          ? '已载入任务说明，请重新选择本次资料'
          : '已载入任务说明，可修改后执行',
    })
  }
  return {
    skillSession,
    retry,
    setPrompt,
    restoreScope: state.isolated && !hasScope && !pending ? restoreScope : undefined,
    transfer: {
      pending,
      prepareSkill: (prompt: string) => request({ prompt, releaseSkill: true }),
      restore,
      paused: state.paused,
      clear: () => show({ kind: 'clear', before: state }),
      cancel: () => show(undefined),
      accept: (action: QuestionChange['action']) => pending && apply(pending, action),
    },
  }
}
