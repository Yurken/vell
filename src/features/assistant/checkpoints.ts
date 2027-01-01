import type { Message, Project } from '../../shared/model'

export type Receipt = {
  action: string
  label: string
  key: string
  time: number
  status: 'pending' | 'saved' | 'cancelled' | 'unknown' | 'interactive' | 'opened'
  target?: { field: string; id: string }
}

const states = {
  pending: '待核实',
  saved: '已保存',
  cancelled: '已取消',
  unknown: '待核实',
  interactive: '待用户完成',
  opened: '已打开',
}

export function receiptLabel(row: Receipt) {
  return row.label + ' · ' + states[row.status]
}

export function interruptReceipts(m: Message) {
  for (const item of m.receipts ?? []) if (item.status === 'pending') item.status = 'unknown'
}

export function resumable(p: Project, m: Message) {
  return !!(
    m.sessionId === p.sessionId &&
    m.error &&
    !m.busy &&
    m.receipts?.length &&
    !m.materialLabels?.length
  )
}

// Derive aliases from the current project order; stable IDs stay in local receipts.
export function currentTarget(p: Project, target?: Receipt['target']) {
  if (!target) return ''
  const groups: Record<string, [string, { id: string }[] | undefined]> = {
    noteId: ['note', p.notes],
    memoryId: ['memory', p.assistantMemories],
    paperId: ['paper', p.papers],
    draftId: ['draft', p.drafts],
    planId: ['plan', p.plans],
    plotId: ['plot', p.plots],
    mindMapId: ['mindmap', p.mindMaps],
    runId: ['run', p.runs],
    submissionId: ['submission', p.submissions],
  }
  const group = groups[target.field]
  if (!group) return ''
  const i = group[1]?.findIndex((x) => x.id === target.id) ?? -1
  return i < 0 ? ' · 当前记录已移除' : ' · ' + group[0] + ':' + (i + 1)
}

// The caller must grant current project access. Never replay the prior answer or original tool arguments.
export function resumeContext(p: Project, m: Message) {
  return [
    '以下是上次中断时的本地操作记录，仅作进度参考。只继续未完成的部分。已保存项先查当前版本，已取消项勿重试，待核实项先核实且勿自动重做。',
    ...(m.receipts ?? []).map((r) => receiptLabel(r) + currentTarget(p, r.target)),
  ].join('\n')
}

export async function operationKey(action: string, args: unknown) {
  const text = JSON.stringify([action, args], (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, value[k]]),
        )
      : value,
  )
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
