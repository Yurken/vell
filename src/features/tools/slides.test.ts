import { expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createProject, newDraft } from '../../shared/model'
import { outline, slidePackage } from './slides'

it('跨页段落使用原稿字符偏移，同段连续片段合并为一个定位入口', () => {
  const p = createProject('课题')
  const d = p.drafts[0]
  const lead = '🔬' + '甲'.repeat(159)
  const rest = '乙'.repeat(183)
  d.blocks = [
    { id: 'empty', text: '' },
    { id: 'a', text: lead + rest },
    { id: 'b', text: '重复' },
    { id: 'c', text: '重复' },
  ]
  const pages = outline(p, d)
  expect(pages[0].passages).toEqual([{ blockId: 'a', index: 1, offset: 0, length: lead.length }])
  expect(pages[1].passages).toEqual([
    { blockId: 'a', index: 1, offset: lead.length, length: rest.length },
    { blockId: 'b', index: 2, offset: 0, length: 2 },
  ])
  expect(pages[2].passages).toEqual([{ blockId: 'c', index: 3, offset: 0, length: 2 }])
  for (const page of pages) {
    const text = page.passages.map(({ index, offset, length }) =>
      d.blocks[index].text.slice(offset, offset + length),
    )
    expect(text.join('')).toEqual(page.lines.join(''))
  }
})

it('同名章节分开成页，不串用上一节的依据', () => {
  const p = createProject('课题')
  const d = p.drafts[0]
  d.frozenRuns = [
    { id: 'r1', name: '第一组', result: '1' },
    { id: 'r2', name: '第二组', result: '2' },
  ]
  d.blocks = [
    { id: 'h1', text: '分析', section: true, runId: 'r1' },
    { id: 'a', text: '相同的正文' },
    { id: 'h2', text: '分析', section: true, runId: 'r2' },
    { id: 'b', text: '相同的正文' },
  ]
  const pages = outline(p, d)
  expect(pages.map((page) => page.refs)).toEqual([['实验 · 第一组'], ['实验 · 第二组']])
  expect(pages.map((page) => page.passages[0].blockId)).toEqual(['a', 'b'])
})

it('导出锁定所选稿件与当时的封面，定位信息、同名其他文稿和对话不入文件', async () => {
  const p = createProject('报告')
  const active = p.drafts[0]
  active.title = '同题'
  active.blocks[0].text = '私密工作稿'
  active.cursor = { blockId: active.blocks[0].id, offset: 2 }
  p.assistantDraft = '私密问题'
  const other = newDraft('同题')
  other.blocks[0].text = '入选正文'
  other.blocks[0].id = 'private-block-id'
  p.drafts.push(other)
  const before = structuredClone(p)
  const task = slidePackage(p, other.id)
  expect(p).toEqual(before)
  p.name = '私密改名'
  other.title = '私密标题'
  other.blocks[0].text = '私密后续编辑'
  const { name, data } = await task
  const zip = unzipSync(data)
  expect(name).toBe('同题')
  expect(strFromU8(zip['ppt/slides/slide1.xml'])).toContain('报告')
  expect(strFromU8(zip['ppt/slides/slide2.xml'])).toContain('入选正文')
  for (const [file, bytes] of Object.entries(zip))
    if (file.endsWith('.xml')) expect(strFromU8(bytes)).not.toMatch(/私密|private-block-id/)
  expect(p.draftId).toBe(active.id)
  expect(p.drafts[0]).toEqual(before.drafts[0])
})

it('选中稿已移除或没有正文时拒绝导出，不回退到活动文稿', async () => {
  const p = createProject('课题')
  p.drafts[0].blocks[0].text = '当前文稿'
  const empty = newDraft('空稿')
  p.drafts.push(empty)
  await expect(slidePackage(p, empty.id)).rejects.toThrow('没有可导出的正文')
  p.drafts.pop()
  await expect(slidePackage(p, empty.id)).rejects.toThrow('文稿已移除')
})
