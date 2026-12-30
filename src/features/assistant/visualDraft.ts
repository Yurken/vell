import type { Message, Project } from '../../shared/model'
import { appendMindNode, createMindMap } from '../mindmap/maps'
import { addPlot, checkPlotLimit } from '../plots/model'
import type { Hit } from '../workspace/find'
import { drawDiagram } from '../plots/drawing'
import { recordDrawing } from '../plots/drawingSession'
import { layoutDiagram } from './diagramLayout'
import type { VisualProposal } from './visualProposal'

export function visualDraft(proposal: VisualProposal) {
  if (proposal.kind === 'diagram') {
    return 'drawing' in proposal.input ? drawDiagram(proposal.input) : layoutDiagram(proposal.input)
  }
  const { title, nodes } = proposal.input
  const map = createMindMap(title)
  let side = 0
  for (const { topic, parent } of nodes) {
    const node = appendMindNode(map, map.nodes[parent].id, { topic })
    if (!parent) node.direction = side++ % 2 === 0 ? 0 : 1
  }
  return map
}

export function visualTarget(project: Project, proposal: VisualProposal): Hit | undefined {
  const { kind, savedId } = proposal
  if (!savedId) return
  if (kind === 'diagram') {
    const plot = project.plots?.find((p) => p.id === savedId && p.kind === 'diagram')
    if (plot) return { tab: 'plots', category: '绘图', title: plot.name, plotId: plot.id }
  } else {
    const map = project.mindMaps?.find((m) => m.id === savedId)
    if (map) return { tab: 'mindmap', category: '思维导图', title: map.nodes[0].topic, mindMapId: map.id }
  }
}

export function saveVisual(
  project: Project,
  message: Message,
  proposal: VisualProposal,
  draft: ReturnType<typeof visualDraft>,
) {
  const live = project.messages.find((m) => m.id === message.id && m.sessionId === message.sessionId)
  const item = live?.visuals?.find((v) => v.kind === proposal.kind)
  if (
    !live ||
    live.busy ||
    live.error ||
    live.unsent ||
    !item ||
    JSON.stringify(item) !== JSON.stringify(proposal)
  )
    return
  const previous = visualTarget(project, item)
  if (previous) return previous
  if ('kind' in draft) {
    if (item.kind !== 'diagram') return
    checkPlotLimit(project, draft)
    addPlot(project, { ...draft, updated: Date.now() })
    const created = project.plots?.[0]
    if (created?.kind === 'diagram') recordDrawing(project, created)
  } else {
    if (item.kind !== 'mindmap') return
    project.mindMaps = [{ ...draft, updated: Date.now() }, ...(project.mindMaps ?? [])]
  }
  item.savedId = draft.id
  return visualTarget(project, item)
}
