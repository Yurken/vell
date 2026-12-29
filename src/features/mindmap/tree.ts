import type MindElixir from 'mind-elixir'
import type { NodeObj } from 'mind-elixir'
import type { MindMap, MindNode } from '../../shared/model'
import { orderedMindNodes } from './maps'

type Links = Pick<MindNode, 'source' | 'noteId'>
export type Canvas = MindElixir<Links>
type Topic = NodeObj<Links>

// Only text and local references cross the boundary. In particular, never pass
// HTML, images, links or arbitrary styles from a restored project to the renderer.
export function toTree(map: MindMap): Topic {
  const path: Topic[] = []
  for (const { node, depth } of orderedMindNodes(map)) {
    const { id, topic, direction, expanded, source, noteId } = node
    const item: Topic = { id, topic, direction, expanded }
    if (source || noteId) {
      item.metadata = { source: source && structuredClone(source), noteId }
      item.tags = [source ? '第 ' + source.page + ' 页' : '笔记']
    }
    if (depth) (path[depth - 1].children ??= []).push(item)
    path[depth] = item
  }
  return path[0]
}

export function fromTree(root: Topic): MindNode[] {
  const nodes: MindNode[] = []
  const stack: { item: Topic; parentId?: string }[] = [{ item: root }]
  while (stack.length) {
    const { item, parentId } = stack.pop()!
    const { id, topic, children, expanded, direction, metadata } = item
    nodes.push({
      id,
      topic,
      ...(parentId && { parentId }),
      ...(parentId === root.id && (direction === 0 || direction === 1) && { direction }),
      ...(expanded === false && { expanded }),
      ...(metadata?.source && { source: structuredClone(metadata.source) }),
      ...(metadata?.noteId && { noteId: metadata.noteId }),
    })
    if (children)
      for (let i = children.length - 1; i >= 0; i--) stack.push({ item: children[i], parentId: id })
  }
  return nodes
}
