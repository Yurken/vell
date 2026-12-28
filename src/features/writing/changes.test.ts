import { expect, it } from 'vitest'
import { createProject, newBlock } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { makeSnapshot } from './shared'
import { changes } from './changes'
import { links } from '../research/shared'
import { filterTimeline, timeline } from '../research/timeline'

it('中间插入段落不会误报顺序变化，书目和原文锚点变化单独呈现', () => {
  const p = createProject('一'),
    d = p.drafts[0]
  const f = createPaper('f', '图.pdf', 42)
  p.papers.push(f)
  d.blocks = [newBlock('第一段'), newBlock('第二段')]
  d.blocks[0].source = { paperId: f.id, page: 1, quote: '甲' }
  const saved = makeSnapshot(d, p)
  d.blocks.splice(1, 0, newBlock('过渡'))
  expect(changes(saved, p, d).map((x) => x.label)).toEqual(['新增 · 第 2 段'])
  d.blocks[0].source!.page = 4
  f.venue = 'Journal'
  expect(changes(saved, p, d).map((x) => x.label)).toEqual(['出处 · 第 1 段', '新增 · 第 2 段', '书目'])
  d.blocks.reverse()
  expect(changes(saved, p, d).map((x) => x.label)).toContain('调整顺序')
})

it('多次实验汇总保留所有原文，送审后更改运行关联不应改写过往时间线', () => {
  const p = createProject('一'),
    d = p.drafts[0]
  for (const id of ['a', 'b'])
    p.runs.push({
      id,
      name: id,
      source: { paperId: id, page: 3, quote: '测试' },
      result: '3',
      config: '',
      log: '',
      created: 1,
    })
  d.blocks = [{ ...newBlock('均值'), runIds: ['a', 'b'] }]
  const saved = makeSnapshot(d, p)
  p.submissions = [
    { id: 's', draftId: d.id, venue: '期刊', status: '已投稿', deadline: '', comments: [], snapshot: saved },
  ]
  p.runs[0].source!.paperId = 'c'
  const rows = links(p)
  expect(rows.filter((r) => r.frozen).map((r) => r.source?.paperId)).toEqual(['a', 'b'])
  expect(rows.filter((r) => r.hit.tab === 'write').map((r) => r.source?.paperId)).toEqual(['c', 'b'])
  expect(filterTimeline(timeline(p), '期刊', 'a')).toHaveLength(1)
  expect(filterTimeline(timeline(p), '期刊', 'c')).toHaveLength(0)
})
