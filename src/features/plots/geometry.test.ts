import { describe, expect, it } from 'vitest'
import { newEdge, newNode, type DiagramEdge, type DiagramNode } from './diagram'
import { connector } from './geometry'

const source = { ...newNode('box', 100, 100), w: 100, h: 60 }
const target = { ...source, id: 'b', x: 400 }
const edge = newEdge(source.id, target.id)

function draw(changes: Partial<DiagramEdge>, node: Partial<DiagramNode> = {}) {
  return connector(source, { ...target, ...node }, { ...edge, ...changes })
}

describe('框架图连线', () => {
  it('水平直线两端精确贴边，按方向生成三角形箭头，短线缩小箭头', () => {
    expect(draw({ arrow: 'both' })).toEqual({
      path: 'M200,130L400,130',
      head: 'M400,130L390,125.5L390,134.5Z',
      tail: 'M200,130L210,134.5L210,125.5Z',
      start: { x: 200, y: 130 },
      end: { x: 400, y: 130 },
      x: 300,
      y: 130,
    })
    expect(draw({ arrow: 'both' }, { x: 210 }).head).toContain('L205.5,')
    expect(draw({ arrow: 'none' })).toMatchObject({ head: '', tail: '' })
    expect(draw({ route: 'elbow' }, { x: 100, y: 300 })).toMatchObject({
      path: 'M150,160L150,300',
      x: 150,
      y: 230,
      tail: '',
    })
  })

  it('斜向直线与椭圆、菱形的实际轮廓相交，手动端点优先', () => {
    const left = { ...source, shape: 'ellipse' as const, h: 100 }
    const right = { ...target, shape: 'diamond' as const, x: 300, y: 300, h: 100 }
    expect(connector(left, right, edge).path).toBe('M185.355,185.355L325,325')
    expect(draw({ start: 'top' }).path).toBe('M150,100L400,125')
    expect(draw({ start: 'right', end: 'bottom' }).path).toBe('M200,130L450,160')
  })

  it('正交连线使用中间通道或显式端口，标签位于实际路径中点', () => {
    expect(draw({ route: 'elbow' }, { y: 250 })).toMatchObject({
      path: 'M200,130L300,130L300,280L400,280',
      x: 300,
      y: 205,
    })
    expect(draw({ route: 'elbow', start: 'bottom', end: 'left' }, { y: 250 })).toMatchObject({
      path: 'M150,160L150,280L400,280',
      x: 215,
      y: 280,
    })
    expect(draw({ route: 'elbow', start: 'top', end: 'top' }).path).toBe('M150,100L150,76L450,76L450,100')
    expect(draw({ route: 'elbow' }, { x: 180, y: 300 }).path).toBe('M150,160L150,230L230,230L230,300')
  })

  it('同侧曲线从端口法线方向出发，标签落在贝塞尔曲线上', () => {
    expect(draw({ route: 'curve', start: 'top', end: 'top' })).toMatchObject({
      path: 'M150,100C150,8 450,8 450,100',
      x: 300,
      y: 31,
      head: 'M450,100L454.5,90L445.5,90Z',
    })
    expect(draw({ route: 'curve' }, { x: 206 }).path).toBe('M200,130C203,130 203,130 206,130')
  })

  it('相邻、重叠和同心模块的连线绕开内部，可根据图高调整返回方向', () => {
    const a = { ...source, y: 350 },
      b = { ...target, x: 140, y: 350 }
    expect(connector(a, b, edge).path).toBe('M150,350L150,326L190,326L190,350')
    expect(connector(a, b, edge, 900).path).toBe('M150,410L150,434L190,434L190,410')
    for (const route of ['straight', 'elbow', 'curve'] as const) {
      for (const x of [100, 150, 200]) {
        const { path, x: cx, y: cy, head, tail } = draw({ route, arrow: 'both' }, { x })
        expect(path + head + tail).not.toMatch(/NaN|Infinity/)
        expect([cx, cy].every(Number.isFinite)).toBe(true)
        expect(head).toMatch(/Z$/)
        expect(tail).toMatch(/Z$/)
      }
    }
  })
})
