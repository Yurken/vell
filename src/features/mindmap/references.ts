import type { Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'

export function shortTopic(text: string) {
  const line = text.trim().replace(/\s+/g, ' ')
  return line.length <= 72 ? line : line.slice(0, 71).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…'
}

// Keep the PDF anchor captured when the node was added, even after the note changes.
export function* mindMapReferences(project: Project, paperId: string) {
  for (const map of project.mindMaps ?? []) {
    for (const node of map.nodes) {
      if (node.source?.paperId !== paperId) continue
      const title = shortTopic(map.nodes[0].topic) + (node.parentId ? ' · ' + shortTopic(node.topic) : '')
      const hit: Hit = {
        tab: 'mindmap',
        category: '思维导图',
        title,
        mindMapId: map.id,
        mindNodeId: node.id,
      }
      yield { key: map.id + '/' + node.id, source: node.source, hit }
    }
  }
}
