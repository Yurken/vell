import type MindElixir from 'mind-elixir'
import { expect, it } from 'vitest'
import { branchPaths } from './branches'

const canvas = {
  container: { style: { getPropertyValue: (key: string) => (key === '--node-gap-x' ? '20px' : '') } },
} as MindElixir
const boxes = { pL: 100, pT: 40, pW: 80, pH: 40, cL: 240, cT: 120, cW: 100, cH: 40 }
const main = { ...boxes, direction: 'rhs' as const, containerHeight: 200 }

it('主分支从父框边缘连到子框边缘，四种路径共用端点', () => {
  const draw = (style: Parameters<typeof branchPaths>[0]) =>
    branchPaths(style).generateMainBranch.call(canvas, main)
  expect(draw('straight')).toBe('M 180 60 L 240 140')
  expect(draw('curve')).toBe('M 180 60 C 210 60 210 140 240 140')
  expect(draw('elbow')).toBe('M 180 60 L 210 60 L 210 140 L 240 140')
  expect(draw('round')).toBe('M 180 60 L 200 60 Q 210 60 210 70 L 210 130 Q 210 140 220 140 L 240 140')
})

it('左右子分支都扣除横向内边距，首层父节点无内边距', () => {
  const draw = branchPaths('straight').generateSubBranch.bind(canvas)
  const right = { ...boxes, direction: 'rhs' as const, cL: 190 }
  const left = { ...boxes, direction: 'lhs' as const, cL: 0, cW: 90 }
  expect(draw({ ...right, isFirst: true })).toBe('M 180 60 L 210 140')
  expect(draw({ ...right, isFirst: undefined })).toBe('M 160 60 L 210 140')
  expect(draw({ ...left, isFirst: true })).toBe('M 100 60 L 70 140')
  expect(draw({ ...left, isFirst: undefined })).toBe('M 120 60 L 70 140')
})

it('向下布局各层均从底边中点连至顶边中点', () => {
  const down = { ...boxes, direction: 'down' as const }
  const curve = branchPaths('curve')
  const expected = 'M 140 80 C 140 100 290 100 290 120'
  expect(curve.generateMainBranch.call(canvas, { ...down, containerHeight: 200 })).toBe(expected)
  for (const isFirst of [true, undefined]) {
    expect(curve.generateSubBranch.call(canvas, { ...down, isFirst })).toBe(expected)
  }
  const draw = branchPaths('round').generateSubBranch.bind(canvas)
  expect(draw({ ...down, cL: 36, isFirst: true })).toBe(
    'M 140 80 L 140 90 Q 140 100 130 100 L 96 100 Q 86 100 86 110 L 86 120',
  )
  expect(draw({ ...down, cL: 90, isFirst: undefined })).toBe('M 140 80 L 140 120')
})

it('向左上方折返时限制圆角半径，避免越过相距很近的端点', () => {
  const draw = branchPaths('round').generateMainBranch.bind(canvas)
  expect(draw({ ...main, direction: 'lhs', cL: -20, cT: 36 })).toBe(
    'M 100 60 L 92 60 Q 90 60 90 58 L 90 58 Q 90 56 88 56 L 80 56',
  )
})
