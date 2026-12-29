import type { PlotKind } from './data'

export const kinds = {
  line: '折线图',
  scatter: '散点图',
  bar: '柱状图',
  box: '箱线图',
  histogram: '直方图',
} satisfies Record<PlotKind, string>

export const palettes = {
  蓝橙: ['#176997', '#c15d21', '#21816b', '#8a5697', '#b53d5b', '#81673d'],
  色觉友好: ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9'],
  自然: ['#21635d', '#bd5a53', '#a38534', '#4e6b9f', '#7a5895', '#799535'],
  灰阶: ['#21252a', '#696e75', '#9a9da1', '#464c54', '#828487', '#b6b8bd'],
}

export const maxPlots = 100
export const projectBytes = 8 * 1024 * 1024
export const maxLabel = 120
export const isDistribution = (kind: PlotKind) => kind === 'box' || kind === 'histogram'
