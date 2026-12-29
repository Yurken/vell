import { useState } from 'react'
import type { Message, Source, WebExcerpt } from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { AnswerEvidence } from '../writing/answerEvidence'

type Action = 'note' | 'proposal' | 'write'
export function useAnswerActions(
  message: Message,
  onNote: (text: string, source?: Source, web?: WebExcerpt) => void,
  onInsert: (item: Insert) => void,
) {
  const [choosing, open] = useState<Action>()
  const close = () => open(undefined)
  function note(source?: Source, web?: WebExcerpt) {
    close()
    if (!message.busy && !message.error) onNote(message.answer, source, web)
  }
  function write(action: Action, evidence?: AnswerEvidence) {
    close()
    if (message.busy || message.error) return
    const { proposal } = message
    const links = evidence
      ? { answerEvidence: evidence }
      : {
          source: action === 'proposal' ? proposal?.source : message.source,
          web: message.web,
        }
    if (action === 'write') onInsert({ text: message.answer, fromAnswer: true, ...links })
    if (action === 'proposal' && proposal?.status === 'pending') {
      const { text, id, draftId, target, baseline } = proposal
      onInsert({ text, proposalId: id, draftId, target, baseline, fromAnswer: true, ...links })
    }
  }
  function choose(action: Action) {
    if (
      message.materialSources?.length ||
      message.webChoices?.length ||
      (message.source && message.web) ||
      (action !== 'note' && message.runChoices?.length)
    )
      return open(action)
    if (action === 'note') note(message.source, message.web)
    else write(action)
  }
  return {
    choose,
    choosing,
    close,
    note,
    insert: (evidence: AnswerEvidence) => {
      if (choosing) write(choosing, evidence)
    },
  }
}
