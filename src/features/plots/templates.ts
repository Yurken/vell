import { emptyDiagram, newEdge, newNode, type DiagramEdge, type Shape, type Tone } from './diagram'

export const templates = {
  fusion: '双路特征融合',
  encoder: '编码器与解码器',
  contrast: '方法对比',
  challenge: '问题与思路',
}
export type Template = keyof typeof templates

// Template content is ordinary, independently editable vector geometry.
export function diagramTemplate(key: Template) {
  const d = emptyDiagram(templates[key])
  function add(
    shape: Shape,
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    color: Tone,
    size = 22,
    bold = false,
  ) {
    const node = { ...newNode(shape, x, y), label, w, h, color, size, bold: bold || shape === 'group' }
    d.nodes.push(node)
    return node.id
  }
  function link(from: string, to: string, options?: Partial<DiagramEdge>) {
    d.edges.push({ ...newEdge(from, to), ...options })
  }
  if (key === 'fusion') {
    d.height = 450
    add('group', '视觉分支', 22, 24, 465, 182, 'blue')
    add('group', '文本分支', 22, 244, 465, 182, 'teal')
    add('group', '跨模态交互', 524, 24, 267, 402, 'violet')
    const joint = add('ellipse', '⊕', 627, 195, 60, 60, 'violet', 32)
    for (const top of [true, false]) {
      const y = top ? 126 : 344
      const color = top ? 'blue' : 'teal'
      const input = add(top ? 'stack' : 'matrix', '', 51, y - 42, 84, 84, color)
      const enc = add('box', top ? '图像编码器' : '文本编码器', 177, y - 35, 150, 70, color)
      const features = add('layers', '', 370, y - 38, 90, 76, color)
      const attention = add('box', top ? '视觉引导注意力' : '文本引导注意力', 555, y - 33, 204, 66, 'violet')
      link(input, enc)
      link(enc, features)
      link(features, attention, { color, label: top ? 'Fᵥ' : 'Fₜ' })
      link(attention, joint)
    }
    const out = add('box', '分类头', 835, 190, 140, 70, 'amber', 23, true)
    link(joint, out, { label: '联合表征' })
    const pred = add('text', '预测结果 ŷ', 824, 320, 164, 48, 'ink', 23)
    link(out, pred)
  }
  if (key === 'encoder') {
    d.height = 435
    add('group', '编码器', 25, 40, 345, 345, 'blue')
    add('group', '解码器', 630, 40, 345, 345, 'teal')
    const input = add('stack', '', 48, 130, 92, 95, 'blue')
    const low = add('box', '浅层特征', 192, 146, 146, 63, 'blue')
    const deep = add('box', '下采样', 192, 278, 146, 63, 'blue')
    const middle = add('matrix', '', 445, 255, 110, 110, 'violet')
    const up = add('box', '上采样', 662, 278, 146, 63, 'teal')
    const concat = add('ellipse', 'C', 704, 146, 62, 62, 'teal', 25, true)
    const output = add('matrix', '', 853, 130, 92, 95, 'teal')
    add('text', '输入', 49, 233, 90, 40, 'ink')
    add('text', '输出', 853, 233, 92, 40, 'ink')
    add('text', '隐空间', 425, 370, 150, 37, 'violet')
    link(input, low)
    link(low, deep)
    link(deep, middle)
    link(middle, up)
    link(up, concat)
    link(concat, output)
    link(low, concat, { dashed: true, label: '跳跃连接', color: 'violet' })
  }
  if (key === 'contrast') {
    d.height = 472
    for (const left of [true, false]) {
      const x = left ? 24 : 514
      const color = left ? 'coral' : 'teal'
      add('group', left ? '(a)  仅使用分类损失' : '(b)  引入对比约束', x, 24, 462, 424, color, 24)
      add(left ? 'dots' : 'clusters', '', x + 54, 100, 356, 222, 'blue')
      add('text', left ? '类别边界模糊' : '类内紧凑，类间分离', x + 33, 346, 396, 58, color, 25, true)
    }
  }
  if (key === 'challenge') {
    d.height = 440
    add('group', '观察', 20, 30, 280, 380, 'slate')
    add('group', '关键问题', 360, 30, 280, 380, 'coral')
    add('group', '研究思路', 700, 30, 280, 380, 'teal')
    const a = add('stack', '', 95, 111, 130, 137, 'blue')
    const b = add('dots', '', 396, 108, 208, 146, 'blue')
    const c = add('clusters', '', 736, 108, 208, 146, 'blue')
    add('text', '不同来源的样本\n具有相似外观', 39, 277, 242, 96, 'ink', 23)
    add('text', '特征空间中\n不同类别相互混叠', 379, 277, 242, 96, 'coral', 23)
    add('text', '加入原型约束\n拉开类别间距', 719, 277, 242, 96, 'teal', 23)
    link(a, b, { label: '表征' })
    link(b, c, { label: '约束' })
  }
  return d
}
