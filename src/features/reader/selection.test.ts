// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { selectedOffsets } from './selection'

it('supports selectable spans split by PDF line breaks and rejects out-of-page text', () => {
  const layer = document.createElement('div')
  const first = document.createTextNode('retrieval')
  const last = document.createTextNode('methods')
  const fragment = document.createElement('span')
  fragment.append(last)
  layer.append(first, document.createElement('br'), fragment)
  const map = {
    text: 'retrieval\nmethods',
    runs: [
      { start: 0, end: 9, node: first },
      { start: 10, end: 17, node: last },
    ],
    layer,
  }
  const range = document.createRange()
  range.setStart(first, 2)
  range.setEnd(last, 3)
  expect(selectedOffsets(map, range)).toEqual({ start: 2, end: 13 })
  range.selectNodeContents(fragment)
  expect(selectedOffsets(map, range)).toEqual({ start: 10, end: 17 })
  range.selectNodeContents(document.createTextNode('other source'))
  expect(selectedOffsets(map, range)).toBeNull()
})
