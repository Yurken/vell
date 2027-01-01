import type { Project } from '../../shared/model'
import { resumable } from './checkpoints'
import { eligibleMessages } from './conversation'
import { readingProgress } from './readingProgress'
import { page, type Args } from '../mcp/access'

export function conversationRows(p: Project) {
  return p.messages.filter((m) => m.sessionId === p.sessionId && !m.unsent)
}

// Private permission is required at BOTH dispatchers. Current session only.
// Do not search attachment answers, imported histories, partial replies, or raw tool output.
export function searchHistory(p: Project, args: Args) {
  const query = String(args.query).trim().toLowerCase()
  if (!query) throw Error('请输入检索词。')
  const eligible = new Set(eligibleMessages(p))
  const matches = conversationRows(p)
    .flatMap((m, i) => {
      if (!eligible.has(m)) return []
      const text = m.question + '\n' + m.answer
      const at = text.toLowerCase().indexOf(query)
      if (at < 0) return []
      return [
        {
          turn: i + 1,
          excerpt: text.slice(Math.max(at - 140, 0), at + query.length + 260),
          created: m.created,
        },
      ]
    })
    .reverse()
  return page(matches, args)
}

export function taskProgress(p: Project, args: Args) {
  const visible = new Set(eligibleMessages(p))
  const rows = conversationRows(p)
    .map((m, i) => ({ m, turn: i + 1 }))
    .filter(({ m }) => visible.has(m) || m.receipts?.length || m.coverage?.order)
  return page(
    rows.reverse().map(({ m, turn }) => {
      const status = m.busy ? 'running' : m.error ? 'interrupted' : 'complete'
      const reading = m.coverage?.order && readingProgress(m.coverage)
      if (reading && !visible.has(m) && !m.receipts?.length)
        return { turn, status, resumable: false, reading }
      return {
        turn,
        status,
        reading,
        resumable: resumable(p, m),
        created: m.created,
        context: m.context,
        calls: m.tools?.length ?? 0,
        operations: m.receipts?.map(({ action, status, time }) => ({ action, status, time })),
      }
    }),
    args,
  )
}
