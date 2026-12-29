import { describe, expect, it } from 'vitest'
import type { Run } from '../../shared/model'
import { parsePlotTable, plotBytes, plotData, runPlotText, type PlotMapping } from './data'

function plot(text: string, options: Partial<PlotMapping> = {}) {
  return plotData(parsePlotTable(text), { kind: 'line', x: 'x', ys: ['y'], ...options })
}

describe('绘图表格', () => {
  it('识别表头分隔符、引号、BOM、嵌套换行与科学计数', () => {
    const table = parsePlotTable('\uFEFF"x\t坐标",y,z\r\n"甲, ""乙""\n丙", -.25E+2,\r\n甲,+2.,0')
    expect(table.headers).toEqual(['x\t坐标', 'y', 'z'])
    expect(table.numeric).toEqual(['y', 'z'])
    expect(table.rows[0][0]).toBe('甲, "乙"\n丙')
    expect(plotData(table, { kind: 'line', x: 'x\t坐标', ys: ['y'] }).series[0].values).toEqual([-25, 2])
    expect(parsePlotTable('\n"x"\ty\n1\t2').numeric).toEqual(['x', 'y'])
  })

  it.each([
    'x,y\nA,1,2',
    'x,y\nA',
    'x,x\nA,1',
    'x,\nA,1',
    '\ty\nA\t1',
    ',\nA,1\nB,2',
    'x,y\n"未闭合,1',
    'x,y\nA"损坏,1',
    'x,y\n"标签"abc,1',
    'x,y\nA,1\0',
    'x,y\nA,\uFFFD',
    'x,y',
  ])('拒绝损坏的输入 %s', (text) => expect(() => parsePlotTable(text)).toThrow())

  it('在绘制前限制字节、行数、列数及列名长度', () => {
    expect(() => parsePlotTable('测'.repeat(plotBytes / 3 + 1))).toThrow(/512 KiB/)
    expect(() => parsePlotTable('y\n' + '1\n'.repeat(5001))).toThrow(/5000/)
    expect(() => parsePlotTable('x,'.repeat(64) + 'y\n1')).toThrow(/64/)
    expect(() => parsePlotTable('x'.repeat(121) + '\n1')).toThrow(/120/)
  })

  it.each(['0x11', '1e309', '1e-9999', 'Infinity', '1.5kg', '=1+1', '3e', '4.5.6'])(
    '无效值 %s 不能变成零或缺测',
    (value) => {
      const text = 'x,y\n1,0\n2,' + value
      expect(parsePlotTable(text).numeric).toEqual(['x'])
      expect(() => plot(text)).toThrow(/第 2 条数据的“y”/)
    },
  )
})

describe('坐标与数据系列', () => {
  it('按原行保留零、负值及缺测，不补点或跨列删除记录', () => {
    const text = 'x,y,z\n3,0,\n1,NA,-3\n2,1e-2,NaN'
    expect(plot(text, { ys: ['y', 'z'] })).toEqual({
      x: [3, 1, 2],
      numericX: true,
      missing: 3,
      series: [
        { name: 'y', values: [0, null, 0.01] },
        { name: 'z', values: [null, -3, null] },
      ],
    })
    expect(plot(text, { kind: 'bar' }).x).toEqual(['3', '1', '2'])
    expect(plot('x,y\n乙,1\n乙,2').x).toEqual(['乙', '乙'])
    expect(() => plot('x,y\n乙,1', { kind: 'scatter' })).toThrow(/横轴/)
    expect(() => plot('x,y\n,1')).toThrow(/横轴/)
    expect(() => plot('x,y\n1,1\nNA,2')).toThrow(/横轴/)
  })

  it('箱线图与直方图支持单列样本，直方图只统计一个系列', () => {
    for (const kind of ['box', 'histogram'] as const) {
      expect(plot('y\n0\n-1\nNA', { kind, x: '' })).toEqual({
        x: [],
        numericX: false,
        missing: 1,
        series: [{ name: 'y', values: [0, -1, null] }],
      })
    }
    expect(() => plot('y,z\n1,2', { kind: 'histogram', ys: ['y', 'z'] })).toThrow(/直方图/)
  })

  it('拒绝无效列、重复选择和不可用的误差列', () => {
    const text = 'x,y,z\n1,2,3'
    for (const ys of [[], ['a'], ['x'], ['y', 'y'], [...'abcdefg']])
      expect(() => plot(text, { ys })).toThrow()
    expect(() => plot('x,y\n1,NA')).toThrow(/没有有效数值/)
    expect(() => plot(text, { error: 'y' })).toThrow(/误差/)
    expect(() => plot(text, { ys: ['y', 'z'], error: 'z' })).toThrow(/误差/)
    expect(() => plot('x,y,z\n1,2,-1', { error: 'z' })).toThrow(/非负/)
    expect(() => plot('x,y,z\n1,2,1\n2,NA,-1', { error: 'z' })).toThrow(/非负/)
    expect(() => plot('x,y,z\n1,2,', { error: 'z' })).toThrow(/非负/)
    expect(plot('x,y,z\n1,-2,0\n2,NA,NA', { error: 'z' }).series[0].errors).toEqual([0, null])
  })

  it('对数坐标检查横纵轴、误差下界和图形类型', () => {
    const text = 'x,y,z\n1,2,2'
    expect(() => plot(text, { error: 'z', logY: true })).toThrow(/误差下界/)
    expect(() => plot(text, { kind: 'bar', logY: true })).toThrow(/柱状图/)
    expect(() => plot(text, { kind: 'histogram', logY: true })).toThrow(/直方图/)
    expect(() => plot('x,y\n0,1', { logX: true })).toThrow(/对数横轴/)
    expect(() => plot('x,y\n1,-1', { logY: true })).toThrow(/对数纵轴/)
    expect(plot(text, { logX: true, logY: true, kind: 'scatter' }).numericX).toBe(true)
  })
})

function run(name: string, result: string, fields: Partial<Run> = {}): Run {
  return {
    id: 'private-id',
    log: 'private-log',
    reported: 'private-reported',
    config: 'private-config',
    name,
    result,
    created: 1,
    ...fields,
  }
}

describe('实验绘图快照', () => {
  it('不带入其他字段，跳过未完成或无效的实验，原样保留实测值并按单位分列', () => {
    const snapshot = runPlotText([
      run('甲\t"一"', '准确率=90％；耗时=5ms'),
      run('乙', '耗时=0.01s；准确率=0', { unit: '%' }),
      run('丙', '准确率=1%；准确率=2%；耗时=5e-3s'),
      run('计划', '准确率=100%', { status: '计划中' }),
      run('失败', '准确率=1%', { status: '失败' }),
      run('无效', '准确率=缺失'),
    ])
    expect(snapshot).not.toMatch(/private|计划|失败|无效/)
    const table = parsePlotTable(snapshot)
    expect(table.headers).toEqual(['实验名称', '准确率 (%)', '耗时 (ms)', '耗时 (s)'])
    expect(table.rows).toEqual([
      ['甲\t"一"', '90', '5', ''],
      ['乙', '0', '', '0.01'],
      ['丙', '', '', '5e-3'],
    ])
  })

  it('对比记录仅带入指定指标且顺序不变，重名标签不合并', () => {
    const runs = [run('乙', 'F1=0.8; loss=0.2'), run('甲', 'F1=0.7; loss=0.1')]
    expect(runPlotText(runs, 'F1')).toBe('实验名称\tF1\n乙\t0.8\n甲\t0.7')
    expect(() => runPlotText(runs, 'unknown')).toThrow(/数值指标/)
    const same = runPlotText([run('甲', 'a (s)=1; a=2s')])
    expect(parsePlotTable(same).numeric).toEqual(['a (s)', 'a (s) [2]'])
  })
})
