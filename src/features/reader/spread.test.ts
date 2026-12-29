// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { pageLayout, selectionSources } from './spread'
import { readingMaterial, studyPages, studyPrompt } from './study'

describe('PDF page pairs', () => {
  it('keeps the actual page on narrow screens and for legacy papers', () => {
    expect(pageLayout(8, 9, 1000)).toMatchObject({ paired: false, first: 8, second: 0, width: 1000 })
    expect(pageLayout(8, 9, 370, true)).toMatchObject({ paired: false, first: 8, second: 0, width: 370 })
    expect(pageLayout(1, 1, 900, true)).toMatchObject({ paired: false, first: 1, second: 0 })
  })
  it('stops at an unpaired last page, and keeps both canvases inside the pane', () => {
    expect(pageLayout(2, 9, 900, true)).toMatchObject({
      paired: true,
      first: 1,
      second: 2,
      width: 443,
      next: 3,
      previous: undefined,
    })
    expect(pageLayout(8, 9, 900, true)).toMatchObject({
      paired: true,
      first: 7,
      second: 8,
      next: 9,
      previous: 5,
    })
    expect(pageLayout(9, 9, 900, true)).toMatchObject({ first: 9, second: 0, next: undefined, previous: 7 })
    expect(pageLayout(8, 8, 900, true)).toMatchObject({ first: 7, second: 8, next: undefined })
  })
  it('stores two source anchors for a drag over the gutter, ignoring controls and other panels', () => {
    const pane = document.createElement('div')
    function layer(text: string) {
      const layer = document.createElement('div')
      const node = document.createTextNode(text)
      layer.append(node)
      pane.append(layer, document.createTextNode('ignore'))
      return { layer, text, runs: [{ node, start: 0, end: text.length }] }
    }
    const left = layer('Methods at the end')
    const right = layer('of page eight.')
    const maps = new Map([
      [8, right],
      [7, left],
    ])
    const range = document.createRange()
    range.setStart(left.runs[0].node, 8)
    range.setEnd(right.runs[0].node, 7)
    expect(selectionSources('id', maps, range)).toEqual([
      { paperId: 'id', page: 7, quote: 'at the end', start: 8, end: 18 },
      { paperId: 'id', page: 8, quote: 'of page', start: 0, end: 7 },
    ])
    range.setStart(right.runs[0].node, 3)
    expect(selectionSources('id', maps, range)).toEqual([
      { paperId: 'id', page: 8, quote: 'page', start: 3, end: 7 },
    ])
    range.selectNodeContents(pane)
    expect(selectionSources('id', maps, range)).toEqual([])
  })
})

describe('PDF material preview', () => {
  it('includes only the consecutive pages explicitly chosen', async () => {
    const read = vi.fn(async (page: number) => '  p' + page + '\n')
    expect(await studyPages(4, 2, 5, read)).toEqual([
      { page: 4, text: '  p4\n' },
      { page: 5, text: '  p5\n' },
    ])
    expect(read).toHaveBeenCalledTimes(2)
    const source = { paperId: 'id', page: 4, quote: '' }
    expect(readingMaterial('Study', source, '  p4\n')).toEqual({
      label: 'Study · 第 4 页',
      source,
      text: '  p4\n',
    })
    expect(studyPrompt('翻译', '日语')).toContain('日语')
    expect(studyPrompt('复现提纲', '中文')).toContain('待确认')
  })
  it('rejects invalid ranges, missing text and failed page reads without substituting another page', async () => {
    const read = vi.fn(async () => ' ')
    for (const [start, count] of [
      [0, 1],
      [2, 1.1],
      [8, 3],
      [3, 7],
      [1, 0],
    ]) {
      await expect(studyPages(start, count, 9, read)).rejects.toThrow('范围')
    }
    expect(read).not.toHaveBeenCalled()
    await expect(studyPages(5, 1, 9, read)).rejects.toThrow('第 5 页没有可选文字')
    await expect(studyPages(4, 2, 9, async (n) => (n === 4 ? 'first' : Promise.reject()))).rejects.toThrow(
      '无法读取第 5 页',
    )
  })
})
