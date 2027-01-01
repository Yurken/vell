import { expect, test } from 'vitest'
import { measurementAt, measurementSpans } from './measurements'

test('选段两端、全文扫描都能保留同一个原文数值和 UTF-16 坐标', () => {
  const values = ['−1.25e-03％', '+.52', '＋１２．６Ｅ－４‰', '±3.05', '1.8\u202f%', '86\\%', '80 ‱', '3.11.6']
  const text = '☘️📊\r\n' + values.join('；') + '.\n'
  const spans = Array.from(measurementSpans(text))
  expect(spans.map(({ start, end }) => text.slice(start, end))).toEqual(values)
  for (let i = 0; i <= text.length; i++)
    expect(measurementAt(text, i), 'offset ' + i).toEqual(spans.find(({ start, end }) => start < i && i < end))
})

test('列表和编号的边界仍可选择，换行后的百分号不改变上一行数值', () => {
  const text = 'R28–R29，TKG-42_A；- 0.34,0.62, 0.45\n1 2 3\n% 另起注释'
  for (const value of ['R28', 'R29', 'TKG-42_A', '0.34', '0.62', '0.45', '1 2', '3\n']) {
    const start = text.indexOf(value)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(measurementAt(text, start)).toBeUndefined()
    expect(measurementAt(text, start + value.length)).toBeUndefined()
  }
  for (const i of [-1, 0.5, NaN, text.length + 1]) expect(measurementAt(text, i)).toBeUndefined()
})
