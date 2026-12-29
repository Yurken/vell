import { describe, expect, it } from 'vitest'
import { parsePlotTable } from './data'
import { plotExample } from './plotFixtures'
import { createPlot, type ScientificPlot } from './model'
import { analyse, axis, boxStats, histogram, linearFit, numberLabel } from './science'

function analyseTable(text: string, options: Partial<ScientificPlot> = {}) {
  const plot = { ...createPlot('测试', text, '表格'), ...options }
  return analyse(plot, parsePlotTable(text))
}

describe('坐标范围与刻度', () => {
  it('在常数、负数和窄区间上保留可区分的有限刻度', () => {
    for (const values of [[0], [-2], [-3, 8], [1.000001, 1.000002]]) {
      const { position, ticks } = axis(values)
      expect(ticks.length).toBeGreaterThan(1)
      expect(new Set(ticks.map((t) => t.text)).size).toBe(ticks.length)
      expect(ticks.every((t) => t.at >= 0 && t.at <= 1)).toBe(true)
      expect(values.every((v) => position(v) >= 0 && position(v) <= 1)).toBe(true)
    }
    expect(numberLabel(-0)).toBe('0')
    expect(numberLabel(-0.00001)).toBe('−1e−5')
    expect(() => axis([])).toThrow(/精度/)
    expect(() => axis([-1e308, 1e308])).toThrow(/精度/)
    expect(() => axis([1e-310, 3e-310])).toThrow(/精度/)
  })

  it('对数轴上等比例间隔等宽，近距离数值仍标刻度，拒绝非正数', () => {
    const { position } = axis([1, 1000], true)
    expect(position(10) - position(1)).toBeCloseTo(position(100) - position(10))
    expect(axis([0.8, 0.9], true).ticks.length).toBeGreaterThan(1)
    expect(() => axis([-1, 1], true)).toThrow(/大于零/)
    expect(() => axis([0, 1], true)).toThrow(/大于零/)
  })

  it('柱图保留零基线和误差范围，全零不扩展到负轴', () => {
    const zero = analyseTable('组别,值\n甲,0\n乙,0')
    expect(zero.yAxis.position(0)).toBe(0)
    expect(zero.yAxis.position(1)).toBe(1)
    const negative = analyseTable('组别,值,误差\n甲,-3,1\n乙,-1,6', { error: '误差' })
    expect(negative.yAxis.position(-7)).toBeGreaterThanOrEqual(0)
    expect(negative.yAxis.position(5)).toBeLessThanOrEqual(1)
  })
})

describe('分布统计', () => {
  it('直方图在分界点左闭右开，最右箱包含最大值，缺测不计频数', () => {
    expect(histogram([0.1, 0.2, 0.3, 0.4, 0.5], 4).map((d) => d.count)).toEqual([1, 1, 1, 2])
    const summary = analyseTable('值\n-1\n0\nNA\n1\n2', { bins: 0 })
    expect(summary.missing).toBe(1)
    expect(summary.bins).toEqual([
      { left: -1, right: 0, count: 1 },
      { left: 0, right: 1, count: 1 },
      { left: 1, right: 2, count: 2 },
    ])
    expect(summary.yAxis.ticks.map((t) => t.text)).toEqual(['0', '1', '2'])
  })

  it('常数直方图保留单个非零宽度的区间，极窄分箱提示更换单位', () => {
    const bins = histogram([0, 0], 10)
    expect(bins).toEqual([{ left: -0.5, right: 0.5, count: 2 }])
    expect(() => histogram([1, 1 + Number.EPSILON], 10)).toThrow(/精度/)
  })

  it('箱线图按 R-7 插值，须端包括围栏上的观测值，忽略缺测', () => {
    const series = { name: '值', values: [3, 1, null, 2, 4] }
    expect(boxStats(series)).toEqual({ q1: 1.75, median: 2.5, q3: 3.25, low: 1, high: 4, outliers: [] })
    expect(series.values).toEqual([3, 1, null, 2, 4])
    expect(boxStats({ name: '值', values: [13, 12, 6, 5, 4, 3, 2, 1, 0] })).toEqual({
      q1: 2,
      median: 4,
      q3: 6,
      low: 0,
      high: 12,
      outliers: [13],
    })
    expect(boxStats({ name: '值', values: [0.05, 0.2, 0.25, 0.3, 0.45] }).outliers).toEqual([])
    expect(boxStats({ name: '值', values: [0.2, 0.2, 0.2, 0.2, 0.21] }).outliers).toEqual([0.21])
  })
})

describe('最小二乘拟合', () => {
  it('按行配对排除缺测，拟合线止于有效样本边界', () => {
    const { fit } = analyseTable('x,y\n1,1\n2,3\n3,2\n4,NA', { kind: 'scatter', fit: true })
    expect(fit?.n).toBe(3)
    expect(fit?.slope).toBeCloseTo(0.5)
    expect(fit?.intercept).toBeCloseTo(1)
    expect(fit?.r2).toBeCloseTo(0.25)
    expect(fit?.points).toEqual([
      { x: 1, y: 1.5 },
      { x: 3, y: 2.5 },
    ])
    const example = plotExample('scatter')
    expect(analyse({ ...example, logX: true }, parsePlotTable(example.text)).fit).toBeUndefined()
  })

  it('响应为非整数常数时没有 R²，相同横坐标无法拟合', () => {
    const flat = linearFit([1, 2, 3], { name: 'y', values: [0.1, 0.1, 0.1] })
    expect(flat).toMatchObject({ slope: 0, intercept: 0.1, r2: undefined })
    expect(() => linearFit([1, 1, 2], { name: 'y', values: [1, 2, null] })).toThrow(/不同的横轴值/)
  })

  it('极小和极大测量单位下得到相同斜率和 R²', () => {
    for (const k of [1e-200, 1e200]) {
      const fit = linearFit([k, 2 * k, 3 * k], { name: 'y', values: [6 * k, 4 * k, 2 * k] })
      expect(fit.slope).toBeCloseTo(-2)
      expect(fit.r2).toBeCloseTo(1)
    }
  })
})
