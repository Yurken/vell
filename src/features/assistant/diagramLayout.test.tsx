import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { validPlotData } from '../backup/plotGuard'
import { DiagramSvg, routes } from '../plots/DiagramSvg'
import { layoutDiagram } from './diagramLayout'
import type { DiagramInput } from './visualProposal'

function check(input: DiagramInput) {
  const d = layoutDiagram(input)
  expect(validPlotData({ plots: [d, layoutDiagram(input)] })).toBe(true)
  expect(d.nodes.map((n) => n.label.replaceAll('\n', ''))).toEqual(input.nodes)
  for (const [i, a] of d.nodes.entries()) {
    for (const b of d.nodes.slice(i + 1)) {
      expect(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y).toBe(true)
    }
  }
  expect(d.edges).toHaveLength(input.edges.length)
  for (const [i, { edge, head }] of routes(d).entries()) {
    const { from, to, label } = input.edges[i]
    expect(edge).toMatchObject({ from: d.nodes[from - 1].id, to: d.nodes[to - 1].id, label: label ?? '' })
    expect(head).toBeTruthy()
  }
  const svg = renderToStaticMarkup(<DiagramSvg diagram={d} />)
  expect(svg).not.toMatch(/NaN|Infinity|<script/)
  return d
}

describe('助手生成的可编辑框架图', () => {
  it('xERTE 的分支并排汇聚，反馈连线沿外侧返回，不遮挡前向分支', () => {
    const d = check({
      title: 'xERTE · 时序子图推理',
      nodes: ['查询', '先验邻居采样', '时间编码', 'TRGA', '注意力剪枝', '逆向表示更新', '候选实体排序'],
      edges: [
        { from: 1, to: 2 },
        { from: 1, to: 3 },
        { from: 2, to: 4 },
        { from: 3, to: 4 },
        { from: 4, to: 5 },
        { from: 5, to: 6 },
        { from: 6, to: 7 },
        { from: 5, to: 2, label: '下一步' },
      ],
    })
    const [query, sample, encoding, attention] = d.nodes
    expect(sample.x).toBe(encoding.x)
    expect(sample.x).toBeGreaterThan(query.x)
    expect(sample.x).toBeLessThan(attention.x)
    const loop = routes(d).at(-1)!
    expect(loop.edge.dashed).toBe(true)
    expect(loop.edge).toMatchObject({ start: 'right', end: 'top', route: 'elbow' })
    expect(loop.y + 12).toBeLessThan(sample.y)
    expect(loop.x + 30).toBeLessThan(1000)
  })

  it('跳连和反馈绕开中间模块，工具输入顺序不决定流向', () => {
    const d = check({
      title: '核心方法',
      nodes: ['输入', '输出', '中间表征'],
      edges: [
        { from: 1, to: 3 },
        { from: 3, to: 2 },
        { from: 1, to: 2, label: '跳跃连接' },
        { from: 2, to: 1, label: '反馈' },
      ],
    })
    expect(d.nodes[1].x).toBeGreaterThan(d.nodes[2].x)
    const middle = d.nodes[2]
    expect(routes(d)[2].y).toBeLessThan(middle.y)
    expect(routes(d)[3].y).toBeGreaterThan(middle.y + middle.h)
  })

  it('长流程和宽分支可换行，保留文字并通过恢复校验', () => {
    for (let count = 2; count <= 12; count++) {
      const nodes = Array.from({ length: count }, (_, i) => (i ? '时'.repeat(30) + '📚' : '<script>'))
      const edges = nodes.slice(1).map((_, i) => ({ from: i + 1, to: i + 2, label: '输出下一层表示' }))
      const chain = check({ title: '流程', nodes, edges })
      expect(chain.nodes[1].label).toContain('\n')
      check({ title: '分支', nodes, edges: edges.map((e) => ({ ...e, from: 1 })) })
    }
  })
})
