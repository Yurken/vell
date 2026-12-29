import { expect, it } from 'vitest'
import { mindStyleIds, type MindMap } from '../../shared/model'
import { appearanceOf, presets, storedAppearance } from './styles'
import { sketchBox, sketchLine } from './sketch'

it('旧导图与新版未知风格使用内置默认值，单独保留已知布局', () => {
  expect(appearanceOf({})).toEqual({ style: 'vell', layout: 'side' })
  const future = { style: '__proto__', layout: 'left' } as unknown as MindMap
  expect(appearanceOf(future)).toEqual({ style: 'vell', layout: 'left' })
  expect(storedAppearance(future)).toStrictEqual(future)
  expect(storedAppearance({ style: undefined, layout: undefined })).toStrictEqual({})
  expect(appearanceOf({ style: 'chalk', layout: 'new-layout' } as unknown as MindMap)).toEqual({
    style: 'chalk',
    layout: 'side',
  })
})

it('同一节点或分支重绘时，手绘轮廓、排线和连线保持稳定', () => {
  for (const id of mindStyleIds) {
    const preset = presets[id]
    if (!preset.sketch) continue
    const options = { preset, stroke: preset.text, width: 135, height: 45, seed: 203, leaf: false }
    const drawing = sketchBox(options)
    expect(drawing).toHaveLength(2)
    expect(sketchBox(options)).toEqual(drawing)
    expect(sketchBox({ ...options, seed: 42 })).not.toEqual(drawing)
  }
  const curve = 'M 10 20 C 20 20 20 90 30 90'
  expect(sketchLine(curve)).not.toBe(curve)
  expect(sketchLine(curve)).toBe(sketchLine(curve))
})
