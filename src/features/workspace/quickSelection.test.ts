import { it, expect } from 'vitest'
import { externalText } from './quickSelection'
it('系统选区仅在明确启用时接收，拒绝超限和不可用载荷', () => {
  expect(externalText('选区', false)).toBeUndefined()
  for (const value of [
    '   ',
    undefined,
    {},
    123,
    'a\u0000b',
    'a\u001bb',
    'a\u007fb',
    'a\u0085b',
    '😀'.repeat(4097),
  ])
    expect(externalText(value, true)).toBeUndefined()
  expect(externalText('   摘录文字 ', true)).toEqual({
    external: true,
    items: [{ label: '外部选区', text: '摘录文字' }],
  })
})
it('外部选区接受制表、换行和恰好达到系统限制的补充字符', () => {
  const text = '甲\r\n乙\t丙' + '🔬'.repeat(4093)
  expect(text.length).toBe(8192)
  expect(externalText(text, true)?.items[0].text).toBe(text)
  expect(externalText(text + '。', true)).toBeUndefined()
})
