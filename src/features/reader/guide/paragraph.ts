import type { Guide, GuideNode, GuideTensor } from './guide'

const tensors = (list: GuideTensor[]) =>
  list.map((t) => [t.name, t.shape, t.dtype].filter(Boolean).join(' ')).join('、')
export const evidenceKind = { figure: '图示', paper: '正文', experiment: '实验', inference: '推断' }
export function paragraph(node: GuideNode) {
  const { io, mechanics, rationale: r } = node
  return [
    node.name,
    node.role,
    io.inputs.length && '输入为 ' + tensors(io.inputs),
    mechanics.intuition,
    mechanics.formula_latex,
    io.outputs.length && '输出为 ' + tensors(io.outputs),
    r?.why_here !== mechanics.intuition && r?.why_here,
    ...node.evidence.map((e) => '【' + evidenceKind[e.kind] + ' · ' + e.locator + '】' + e.claim),
    node.note && '【旁注】' + node.note,
  ]
    .filter(Boolean)
    .join('\n')
}
export function transcript(guide: Guide) {
  return [
    guide.meta.title,
    guide.meta.core_insight,
    guide.meta.overview_summary,
    ...guide.nodes.map(paragraph),
    ...guide.meta.uncertainties.map((q) => '待核实 · ' + q),
  ].join('\n\n')
}
