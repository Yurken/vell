import type { MindMap, MindNode } from '../../shared/model'

export const themes = {
  midnight: { name: '深海', paper: '#12253e', ink: '#f3f6fb', accent: '#86d8d2' },
  journal: { name: '书页', paper: '#f6f1e6', ink: '#372f29', accent: '#99492b' },
  pine: { name: '松径', paper: '#17433b', ink: '#f8f8e9', accent: '#c2dc89' },
  sky: { name: '晴空', paper: '#eef4fc', ink: '#122f57', accent: '#305fb5' },
  plum: { name: '暮紫', paper: '#342b46', ink: '#fbf3fe', accent: '#f5b7b4' },
  minimal: { name: '素白', paper: '#fdfdfc', ink: '#222529', accent: '#505961' },
}
export const ratios = { auto: '自动', '16:9': '16:9', '4:3': '4:3', '3:2': '3:2', '9:16': '9:16' }
export const topicOptions = { auto: '自动', all: '每个节点', off: '不显示' }
export const listOptions = { auto: '自动', all: '所有分支', off: '不显示' }
export const modes = {
  drill: '逐项展示并深入分支',
  reveal: '逐项展示后讲解分支',
  page: '整页展示',
  level: '按层级展示',
}
export const layouts = {
  numbered: '编号列表',
  bullet: '项目符号',
  caption: '小标题',
  tree: '树形',
  row: '横排',
}

const choices = {
  theme: themes,
  ratio: ratios,
  topics: topicOptions,
  lists: listOptions,
  mode: modes,
  layout: layouts,
}
export type PresentationSettings = { [K in keyof typeof choices]: keyof (typeof choices)[K] }
export const defaultPresentation: PresentationSettings = {
  theme: 'midnight',
  ratio: 'auto',
  topics: 'auto',
  lists: 'auto',
  mode: 'drill',
  layout: 'numbered',
}

export function validPresentation(value: unknown): value is PresentationSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const fields = value as Record<string, unknown>
  for (const [key, options] of Object.entries(choices)) {
    const field = fields[key]
    if (typeof field !== 'string' || !Object.hasOwn(options, field)) return false
  }
  return fields.topics !== 'off' || fields.lists !== 'off'
}

type Subject = { node: MindNode; parent?: MindNode; depth: number }
export type Slide = Subject &
  (
    | { kind: 'topic' }
    | { kind: 'list'; items: { node: MindNode; caption?: string }[]; offset: number; shown: number }
  )

// One step per reveal, sharing the same small page of items. Work iteratively so a
// very deep branch and the canvas's expanded/collapsed state never affect playback.
export function presentationSlides(map: MindMap, settings: PresentationSettings) {
  const { topics, lists, mode, layout } = settings
  const children = new Map<string, MindNode[]>()
  for (const node of map.nodes) {
    if (!node.parentId) continue
    const siblings = children.get(node.parentId) ?? []
    siblings.push(node)
    children.set(node.parentId, siblings)
  }
  const capacity = layout === 'row' || layout === 'caption' ? 3 : 5
  const slides: Slide[] = []
  type Visit = Subject & { kind: 'visit'; listed: boolean }
  const pending: (Slide | Visit)[] = [{ kind: 'visit', node: map.nodes[0], depth: 0, listed: false }]
  while (pending.length) {
    const step = pending.pop()!
    if (step.kind !== 'visit') {
      slides.push(step)
      continue
    }
    const { node, depth, parent, listed } = step
    const branch = children.get(node.id) ?? []
    // Auto avoids repeating leaf topics already visible in a list. A one-node
    // map always gets a title page, even in a list-only presentation.
    const ownPage = !listed || branch.length || node.content?.picture || node.content?.equation
    if ((!parent && !branch.length) || topics === 'all' || (topics === 'auto' && ownPage)) {
      slides.push({ kind: 'topic', node, parent, depth })
    }
    if (!branch.length) continue
    const showList = lists === 'all' || (lists === 'auto' && (branch.length > 1 || topics === 'off'))
    const visit = (child: MindNode): Visit => ({
      kind: 'visit',
      node: child,
      parent: node,
      depth: depth + 1,
      listed: showList,
    })
    const sequence: (Slide | Visit)[] = []
    if (showList) {
      for (let offset = 0; offset < branch.length; offset += capacity) {
        const items = branch.slice(offset, offset + capacity).map((child) => ({
          node: child,
          caption:
            layout === 'caption'
              ? children
                  .get(child.id)
                  ?.slice(0, 3)
                  .map((n) => n.topic)
                  .join(' · ')
              : undefined,
        }))
        const page = { kind: 'list', node, parent, depth, items, offset } as const
        if (mode === 'drill' || mode === 'reveal') {
          for (const [index, item] of items.entries()) {
            sequence.push({ ...page, shown: index + 1 })
            if (mode === 'drill') sequence.push(visit(item.node))
          }
        } else sequence.push({ ...page, shown: items.length })
      }
    }
    if (!showList || mode !== 'drill') for (const child of branch) sequence.push(visit(child))
    for (let i = sequence.length - 1; i >= 0; i--) pending.push(sequence[i])
  }
  if (mode === 'level') slides.sort((a, b) => a.depth - b.depth)
  return slides
}
