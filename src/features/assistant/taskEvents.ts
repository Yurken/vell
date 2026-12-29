import type { Message, PassageEdit, Source } from '../../shared/model'
import { sourceScope } from './shared'

export type Event = {
  type: 'started' | 'done' | 'tool' | 'cancelled' | 'delta' | 'proposal' | 'usage' | 'error'
  usage?: Message['usage']
  name: string
  text: string
  message: string
  proposalId: string
  seq: number
  taskId: string
  projectId: string
  sessionId: string
}
type Context = {
  source?: Source
  anchors: (Source | undefined)[]
  passage?: PassageEdit
  draftId: string
  target: { id: string; text: string }
}
export function applyEvent(m: Message, e: Event, { source, anchors, passage, draftId, target }: Context) {
  // Each usage event replaces the previous cumulative total, including late stream frames.
  if (e.type === 'usage' && e.usage) m.usage = e.usage
  if (e.type === 'delta') m.answer += e.text
  if (e.type === 'tool') {
    if (e.name === 'read_page' && source) Object.assign(m, sourceScope(anchors, source))
    ;(m.tools ??= []).push(e.name === 'read_page' ? '读取原文' : '提出文稿建议')
  }
  if (e.type === 'proposal')
    m.proposal = {
      id: e.proposalId,
      text: e.text,
      draftId: passage?.draftId ?? draftId,
      status: 'pending',
      target: passage?.blockId ?? target.id,
      baseline: passage?.baseline ?? target.text,
      source: m.source,
    }
  if (e.type === 'error' || e.type === 'cancelled') m.error = e.message || '任务已停止'
}
