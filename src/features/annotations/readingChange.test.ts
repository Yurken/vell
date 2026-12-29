import { expect, it } from 'vitest'
import { readingChange } from './readingChange'

it('只改一处同单位数值，保持正文措辞、其他编号和引用', () => {
  expect(readingChange('样本直径为 31 μm', '样本直径为 37 μm', '初测 31 μm，见表 1 [31]。')).toEqual({
    from: '31',
    to: '37',
    preview: '初测 37 μm，见表 1 [31]。',
  })
  expect(readingChange('比例 2.5%', '比例 2.75%', '注：比例 2.5%。')?.preview).toBe('注：比例 2.75%。')
  expect(readingChange('样本量 20', '样本量 24', '样本量 20 人。')?.preview).toBe('样本量 24 人。')
})

it('单位冲突、多个数字变化、多次出现、未标注单位且缺上下文时不建议替换', () => {
  for (const text of ['31 mm', '131 μm', '[31]', '31 μm 与 31 μm', '31 μm 和 31.0 μm', '31', '31 μm/s'])
    expect(readingChange('直径 31 μm', '直径 37 μm', text)).toBeUndefined()
  expect(readingChange('31', '37', '样本 31')).toBeUndefined()
  expect(readingChange('31%', '37', '旧值 31%')).toBeUndefined()
  expect(readingChange('31 μm', '37 mm', '旧值 31 μm')).toBeUndefined()
  expect(readingChange('31 μm，2组', '37 μm，3组', '旧值 31 μm')).toBeUndefined()
  expect(readingChange('1.5 ms', '2.5 ms', '1.5 ms')).toBeUndefined()
})
