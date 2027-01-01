import type { Message, Project } from '../../shared/model'

// Older messages may predate excludeFromHistory. Never expand a one-use grant on retry.
export function isIsolatedMessage(m: Message) {
  return !!(
    m.unsent ||
    m.excludeFromHistory ||
    m.memoryRefs?.length ||
    m.materialMemoryRefs?.length ||
    m.materialLabels?.length ||
    m.source ||
    m.materialSources?.length ||
    m.web ||
    m.webChoices?.length ||
    m.runChoices?.length ||
    m.replyTarget ||
    m.submissionTarget ||
    m.matrix ||
    m.study ||
    m.passage
  )
}

export function questionState(p: Project) {
  return {
    projectId: p.id,
    session: p.sessionId,
    draft: p.assistantDraft ?? '',
    paused: p.assistantPaused ?? '',
    isolated: !!p.assistantDraftOnly,
  }
}
export type QuestionState = ReturnType<typeof questionState>

export type QuestionChange =
  | { action: 'replace' | 'pause'; prompt: string; isolated?: boolean }
  | { action: 'restore' | 'swap' | 'clear' }

export function needsConfirmation(state: QuestionState, hasScope: boolean, prompt?: string) {
  return hasScope || (!!state.draft.trim() && (state.draft !== prompt || state.isolated))
}

export function mayPause(state: QuestionState) {
  return !!state.draft.trim() && !state.paused.trim()
}

// The two slots store text only. Never move a source, tool result, template or authorization between requests.
export function changeQuestion(p: Project, before: QuestionState, change: QuestionChange) {
  const state = questionState(p)
  if (
    state.projectId !== before.projectId ||
    state.session !== before.session ||
    state.draft !== before.draft ||
    state.paused !== before.paused ||
    state.isolated !== before.isolated
  )
    return false

  if ('prompt' in change) {
    if (change.action === 'pause') {
      if (!mayPause(state)) return false
      p.assistantPaused = state.draft
    }
    p.assistantDraft = change.prompt
    if (change.isolated) p.assistantDraftOnly = true
    else delete p.assistantDraftOnly
    return true
  }

  if (!state.paused.trim()) return false
  if (change.action === 'swap') {
    if (!state.draft.trim()) return false
    p.assistantPaused = state.draft
  } else delete p.assistantPaused

  if (change.action !== 'clear') {
    p.assistantDraft = state.paused
    p.assistantDraftOnly = true
  }
  return true
}
