import { uid, type MindMap, type MindNode } from '../../shared/model'

export const readingTopics = [
  '研究背景',
  '问题定义',
  '已有不足',
  '核心思想',
  '研究方法',
  '实验结果',
  '局限性',
  '研究联系',
]

export function createMindMap(title: string): MindMap {
  return { id: uid(), nodes: [{ id: uid(), topic: title.trim() || '中心主题' }], updated: Date.now() }
}

export function appendMindNode(
  map: MindMap,
  parentId: string,
  data: Pick<MindNode, 'topic' | 'source' | 'noteId'>,
): MindNode {
  const byId = new Map(map.nodes.map((node) => [node.id, node]))
  let parent = byId.get(parentId)
  if (!parent) throw new Error('找不到父节点')
  while (parent) {
    delete parent.expanded
    parent = parent.parentId ? byId.get(parent.parentId) : undefined
  }
  const node = { id: uid(), parentId, ...data }
  map.nodes.push(node)
  map.updated = Date.now()
  return node
}

// Numeric parents come from the validated proposal, with 0 denoting the root.
// Count existing primary branches so their sides remain stable across batches.
export function appendTopics(map: MindMap, rows: { topic: string; parent: number }[]) {
  let side = map.nodes.filter((n) => n.parentId === map.nodes[0].id).length
  for (const { topic, parent } of rows) {
    const node = appendMindNode(map, map.nodes[parent].id, { topic })
    if (!parent) node.direction = side++ % 2 === 0 ? 0 : 1
  }
}

// Persist a flat list, but preserve sibling order for the canvas, parent picker and outline.
export function* orderedMindNodes(map: MindMap) {
  const children = new Map<string, MindNode[]>()
  for (const node of map.nodes) {
    if (!node.parentId) continue
    const branch = children.get(node.parentId) ?? []
    branch.push(node)
    children.set(node.parentId, branch)
  }
  const stack = [{ node: map.nodes[0], depth: 0 }]
  while (stack.length) {
    const item = stack.pop()!
    yield item
    const branch = children.get(item.node.id) ?? []
    for (let i = branch.length - 1; i >= 0; i--) stack.push({ node: branch[i], depth: item.depth + 1 })
  }
}
