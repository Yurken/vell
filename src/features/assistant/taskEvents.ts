import type { Message, PassageEdit, Source } from '../../shared/model'
import { sourceScope } from './shared'
import { visualProposal } from './visualProposal'

export type Event = {
  used?: number
  capacity?: number
  pruned?: number
  type: 'context' | 'started' | 'done' | 'tool' | 'cancelled' | 'delta' | 'proposal' | 'usage' | 'error'
  usage?: Message['usage']
  visual?: unknown
  drawingPart?: number
  pages?: number[]
  row?: string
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
  visualTools?: boolean
  grant?: import('./corpus').ScopedRequest
  source?: Source
  anchors: (Source | undefined)[]
  passage?: PassageEdit
  draftId: string
  target: { id: string; text: string }
}
export function applyEvent(
  m: Message,
  e: Event,
  { source, anchors, passage, draftId, target, grant, visualTools }: Context,
) {
  // Each usage event replaces the previous cumulative total, including late stream frames.
  if (e.type === 'context' && m.context && typeof e.used === 'number') {
    m.context.used = e.used
    if (e.capacity && e.capacity > 0) m.context.capacity = e.capacity
    m.context.pruned = e.pruned
  }
  if (e.type === 'usage' && e.usage) m.usage = e.usage
  if (e.type === 'delta') m.answer += e.text
  if (e.type === 'tool') {
    if (e.drawingPart !== undefined) return
    if (e.name === 'propose_diagram' || e.name === 'propose_drawing' || e.name === 'propose_mindmap') {
      if (!visualTools || m.matrix) return
      const proposal = visualProposal(e.name, e.visual)
      if (!proposal && e.name === 'propose_drawing') {
        m.error = '模型返回的绘图指令无效，未创建画布。请重新生成。'
        return
      }
      if (!proposal || m.visuals?.some((v) => v.kind === proposal.kind)) return
      ;(m.visuals ??= []).push(proposal)
      ;(m.tools ??= []).push(proposal.kind === 'diagram' ? '生成示意图草案' : '生成思维导图草案')
      return
    }
    if (e.name === 'read_page' && source) Object.assign(m, sourceScope(anchors, source))
    const labels: Record<string, string> = {
      read_page: '读取原文',
      propose_draft: '提出文稿建议',
      search_selected_papers: '检索所选文献',
      read_selected_page: '阅读所选页面',
      read_selected_pages: '批量阅读',
      inspect_selected_runs: '核对所选实验',
      propose_matrix_patch: '提出对比建议',
    }
    if (!Object.hasOwn(labels, e.name)) return
    let label = labels[e.name]
    if (
      e.name === 'read_selected_pages' ||
      e.name === 'read_selected_page' ||
      e.name === 'search_selected_papers'
    ) {
      if (!grant?.corpus || !e.pages?.every((i) => Number.isInteger(i) && !!grant.origins[i])) return
      const refs = e.pages.map((i) => grant.origins[i])
      const located = sourceScope([undefined, ...(m.materialSources ?? []), ...refs])
      Object.assign(m, located)
      if (e.name !== 'search_selected_papers') {
        m.coverage = {
          total: grant.corpus.pages.length,
          pages: [...new Set([...(m.coverage?.pages ?? []), ...e.pages])].sort((a, b) => a - b),
        }
        if (e.name === 'read_selected_pages')
          label +=
            ' · ' +
            e.pages
              .map((i) => grant.corpus!.pages[i].paperId + ' 第 ' + grant.corpus!.pages[i].page + ' 页')
              .join('、')
      }
      if (e.name === 'read_selected_page' && refs.length === 1)
        label += ' · ' + grant.corpus.pages[e.pages[0]].label
    }
    if (e.name === 'propose_matrix_patch') {
      const parts = e.row?.split('｜')
      if (
        !m.matrix ||
        !parts ||
        parts.length !== 4 ||
        !parts[3] ||
        !grant?.matrix?.some((r) => r.code === parts[0] && r.text.includes(parts[3]))
      )
        return
      m.answer += (m.answer ? '\n' : '') + e.row + '\n'
    }
    ;(m.tools ??= []).push(label)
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
