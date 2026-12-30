import { describe, it, expect } from 'vitest'
import { validPlotData } from '../backup/plotGuard'
import { diagramTemplate } from './templates'
import { attach, emptyDiagram, newNode, newEdge } from './diagram'
import { DrawingQueue, intermediate, cursorCount, overlappingBlocks, previewPace } from './drawingPlan'

describe('多光标绘制', () => {
  it('根据相邻两批的到达时间调节光标，末批及时追上，延迟过长也不空转', () => {
    const slow = previewPace(92, 68000)
    const quick = previewPace(92, 3000)
    const end = previewPace(92)
    expect(slow.cursors).toBeLessThan(quick.cursors)
    const time = (pace: typeof slow) => Math.ceil(92 / pace.cursors) * pace.duration
    expect(time(slow)).toBeGreaterThan(50000)
    expect(time(slow)).toBeLessThanOrEqual(60000)
    expect(time(quick)).toBeLessThan(3000)
    expect(time(end)).toBeLessThan(1200)
    expect(previewPace(1, 120000).duration).toBeLessThanOrEqual(1050)
    expect(previewPace(0).duration).toBeGreaterThan(0)
  })
  it('手改期间添加、改名、移动、删除均保留，不复活已删除模块及其连线，支持反复交接', () => {
    const target = emptyDiagram()
    const [a, b, c, d] = (target.nodes = [20, 220, 420, 620].map((x) => newNode('box', x, 50)))
    target.edges = [newEdge(a.id, c.id), newEdge(b.id, c.id), newEdge(c.id, d.id)]
    const q = new DrawingQueue({ target }, 2)
    q.advance()
    const kept = q.sheet.nodes[0]
    const removed = q.sheet.nodes[1]
    const added = newNode('text', 55, 400)
    const edited = { ...q.sheet, nodes: [{ ...kept, label: '手工改名', y: 192 }, added] }
    const next = q.resume(edited, () => {})
    expect(next.batch.every((s) => ![kept.id, removed.id, added.id].includes(s.id))).toBe(true)
    next.advance()
    const moved = {
      ...next.sheet,
      nodes: next.sheet.nodes.map((n) => (n.id === b.id ? { ...n, y: 230 } : n)),
    }
    const final = next.resume(moved, () => {})
    while (final.batch.length) final.advance()
    expect(final.result().diagram.nodes).toEqual(moved.nodes)
    expect(final.result().diagram.nodes).toContainEqual(edited.nodes[0])
    expect(final.result().diagram.nodes).toContainEqual(added)
    expect(final.result().diagram.nodes.some((n) => n.id === removed.id)).toBe(false)
    expect(final.result().diagram.edges.every((e) => e.from !== removed.id && e.to !== removed.id)).toBe(true)
    expect(validPlotData({ plots: [final.result().diagram] })).toBe(true)
    expect(final.completed).toBe(final.total)
  })
  it('手改覆盖尚未画到的修改，校验失败时可修正后重新交还', () => {
    const before = emptyDiagram()
    before.nodes = [newNode('box', 20, 20), newNode('box', 250, 40)]
    const target = { ...before, nodes: before.nodes.map((n) => ({ ...n, label: '自动改写' })) }
    const q = new DrawingQueue({ before, target }, 1)
    q.advance()
    const edited = { ...q.sheet, nodes: [q.sheet.nodes[0], { ...q.sheet.nodes[1], label: '保留我的标题' }] }
    expect(() =>
      q.resume(edited, () => {
        throw Error('越界')
      }),
    ).toThrow('越界')
    expect(q.job.before).toBe(before)
    expect(q.job.target).toBe(target)
    const next = q.resume(edited, () => {})
    expect(next.batch).toHaveLength(0)
    expect(next.result().diagram).toEqual(edited)
  })
  it('续画保留正在移动的光标和已完成的图元，等待期间可以接管', () => {
    const first = emptyDiagram()
    first.nodes.push(newNode('box', 60, 90))
    const q = new DrawingQueue({ target: first, pending: true }, 2)
    const pointer = q.batch[0]
    const next = { ...first, nodes: [...first.nodes, newNode('box', 340, 90)] }
    q.append(next, false)
    expect(q.batch[0]).toBe(pointer)
    q.advance()
    expect(q.result(true).diagram.nodes).toEqual(first.nodes)
    expect(q.batch[0].origin).toEqual(pointer.to)
    q.advance()
    expect(q.batch).toHaveLength(0)
    q.changeCount(4)
    const last = { ...next, edges: [newEdge(first.nodes[0].id, next.nodes[1].id)] }
    q.append(last, true)
    expect(q.batch).toHaveLength(1)
    expect(q.batch[0].line).toBeDefined()
    q.advance()
    expect(q.result().diagram).toEqual(last)
    expect(q.completed).toBe(3)
    expect(() => q.append(last, true)).toThrow()
  })
  it('检测模块重叠并给出真实编号，保留分区和文字覆盖', () => {
    const d = emptyDiagram()
    d.nodes = [
      newNode('group', 0, 0),
      newNode('box', 15, 10),
      newNode('text', 20, 10),
      newNode('box', 50, 15),
    ]
    expect(overlappingBlocks(d)).toEqual([[2, 4]])
    d.nodes[3].x = 180
    expect(overlappingBlocks(d)).toEqual([])
  })
  it('自动选择光标数量，区域只写一次，等端点齐备再画线，切换速度或光标不改变图层顺序', () => {
    const target = diagramTemplate('fusion')
    expect([2, 8, 25, 65, 142, 450].map((n) => cursorCount(n, 0))).toEqual([1, 2, 3, 4, 6, 8])
    const waves: number[] = []
    for (const count of [1, 2, 3, 4, 5, 6, 7, 8, 0]) {
      const q = new DrawingQueue({ target }, count)
      let batches = 0
      const seen = new Set<string>()
      while (q.batch.length) {
        for (const { id, item, line } of q.batch) {
          expect(seen.has(id)).toBe(false)
          if (line && 'from' in item) {
            expect(seen.has(item.from)).toBe(true)
            expect(seen.has(item.to)).toBe(true)
          }
          seen.add(id)
        }
        batches++
        q.advance()
        expect(validPlotData({ plots: [q.sheet] })).toBe(true)
      }
      expect(q.result().diagram).toStrictEqual(target)
      expect(seen.size).toBe(target.nodes.length + target.edges.length)
      waves.push(batches)
    }
    expect(waves[3]).toBeLessThan(waves[0] / 2)
    expect(waves[7]).toBeLessThan(waves[1])
  })
  it('调整元素时使用中间坐标并带动连线，删除前改接，接管只保留已完成步骤', () => {
    const before = diagramTemplate('fusion')
    const bytes = JSON.stringify(before)
    const target = structuredClone(before)
    const prev = target.nodes.find((n) => n.label === '图像编码器')!
    prev.x += 40
    prev.label = '编码器 B'
    const remove = target.nodes.find((n) => n.label === '分类头')!
    target.nodes = target.nodes.filter((n) => n !== remove)
    target.edges = target.edges
      .filter((e) => e.to !== remove.id)
      .map((e) => (e.from === remove.id ? attach(e, 'start', { node: prev.id }) : e))
    const q = new DrawingQueue({ before, target }, 1)
    q.advance()
    const middle = intermediate(q.sheet, q.batch, 0.55).nodes.find((n) => n.id === prev.id)!
    expect(middle.x).toBeGreaterThan(prev.x - 40)
    expect(middle.x).toBeLessThan(prev.x)
    q.advance()
    const handoff = q.result(true)
    expect(handoff).toMatchObject({ outcome: 'taken_over', completed: 2 })
    expect(handoff.diagram.nodes).toContainEqual(prev)
    expect(handoff.diagram.nodes).toContainEqual(remove)
    q.changeCount(5)
    while (q.batch.length) {
      q.advance()
      expect(validPlotData({ plots: [q.sheet] })).toBe(true)
    }
    expect(q.result().diagram).toStrictEqual(target)
    expect(JSON.stringify(before)).toBe(bytes)
  })
  it('支持竖版、曲线、独立折点和动态重分区，每一步均可作为可编辑图稿保存', () => {
    const target = emptyDiagram()
    target.canvasWidth = 1320
    target.height = 2300
    target.nodes = Array.from({ length: 54 }, (_, i) =>
      newNode('box', (i % 6) * 216, Math.floor(i / 6) * 226),
    )
    target.edges = target.nodes
      .slice(1)
      .map((n, i) => ({ ...newEdge(target.nodes[i].id, n.id), route: 'curve' }))
    target.edges.push({
      ...newEdge('', ''),
      startPoint: [30, 30],
      waypoints: [[30, 1280]],
      endPoint: [1190, 1900],
    })
    const q = new DrawingQueue({ target }, 8)
    q.advance()
    q.changeCount(1)
    expect(q.batch.length).toBe(1)
    q.advance()
    q.changeCount(4)
    while (q.batch.length) {
      expect(q.batch.every((s) => s.from.x >= 0)).toBe(true)
      q.advance()
      expect(validPlotData({ plots: [q.sheet] })).toBe(true)
    }
    expect(q.completed).toBe(108)
    expect(q.sheet).toStrictEqual(target)
  })
})
