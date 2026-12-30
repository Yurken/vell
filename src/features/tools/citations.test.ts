import { expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createProject, type Source } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { exportProject } from './exportProject'
import { diagnose } from './shared'
import { outline, slides } from './slides'

const a: Source = { paperId: 'a', page: 3, quote: '私密原句' }
const b: Source = { paperId: 'b', page: 3, quote: '私密摘录' }

function data() {
  const p = createProject('对照')
  const d = p.drafts[0]
  d.title = '工作稿'
  p.papers = ['a', 'b'].map((id) => ({ ...createPaper(id, '新题名.pdf', 1), authors: 'Li', year: '2026' }))
  p.runs = [{ id: 'r', name: '当前实验', result: 'acc=82%', config: '', log: '私密日志', created: 1 }]
  d.frozenPapers = p.papers.map(({ id, authors, year, doi }) => ({ id, title: '原论文', authors, year, doi }))
  d.frozenRuns = [{ id: 'r', name: '原实验', result: 'acc=77%' }]
  d.blocks = [
    {
      id: 'x',
      text: '正文包含 32 个观测值。',
      web: {
        id: 'w',
        title: '网页记录',
        authors: 'Li',
        year: '2026',
        doi: '',
        url: 'https://example.org/',
        accessed: '2026-11-04',
        quote: '私密网页',
      },
      extraSources: [a, { ...a, start: 3, end: 4 }, b, { ...b, page: 8 }],
      runId: 'r',
    },
  ]
  return { p, d, block: d.blocks[0] }
}

it('文稿校验逐页检查，缺失原件不能用冻结书目代替，同页有选区时不用再补原句', () => {
  const { p, d, block } = data()
  delete block.web
  delete block.runId
  block.extraSources = [{ ...a, quote: '' }, a, b, { ...b, quote: '', page: 4 }]
  expect(diagnose(p, d).map((issue) => issue.category)).toEqual(['仅有页码'])
  p.removedPapers = [{ paper: p.papers[0], removed: 1, topicIds: [] }]
  p.papers = []
  const issues = diagnose(p, d)
  expect(issues.map((issue) => issue.category)).toEqual(['原文已移除', '原文缺失', '原文缺失', '仅有页码'])
  expect(issues[3].title).toContain('原论文 · 第 4 页')
  expect(issues.every((i) => i.passage?.blockId === 'x' && i.draftId === d.id)).toBe(true)
  delete block.extraSources
  expect(diagnose(p, d)[0].category).toBe('数字未关联来源')
})

it('PPT 同页同题的不同文献独立，页码和实验沿用冻结值，原句与日志不外带', async () => {
  const { p, d } = data()
  expect(outline(p, d)[0].refs).toEqual([
    '网页记录 · https://example.org/ · 访问日期 2026-11-04',
    '原论文 · 第 3 页',
    '原论文 · 第 3 页',
    '原论文 · 第 8 页',
    '实验 · 原实验',
  ])
  const entries = unzipSync(await slides(p, d))
  const xml = strFromU8(entries['ppt/slides/slide2.xml'])
  expect(xml.match(/原论文 · 第 3 页/g)).toHaveLength(2)
  expect(xml).toContain('原论文 · 第 8 页')
  expect(xml).toContain('网页记录')
  expect(xml).toContain('原实验')
  expect(xml).not.toMatch(/私密|当前实验|新题名/)
})

it('仅主图参与裁剪，多页正文的每张幻灯片保留附加引用及汇总实验', () => {
  const { p, d, block } = data()
  delete block.web
  block.source = { ...a, rect: { x: 0, y: 0, w: 0.3, h: 0.4 } }
  block.figure = true
  block.runIds = ['r']
  block.text = '长'.repeat(320)
  const pages = outline(p, d)
  expect(pages).toHaveLength(2)
  expect(pages[0].figure).toEqual(block.source)
  expect(pages[1].figure).toBeUndefined()
  expect(pages[1].refs).toEqual(pages[0].refs)
  expect(pages[0].refs).toEqual(['原论文 · 第 3 页', '原论文 · 第 3 页', '原论文 · 第 8 页', '实验 · 原实验'])
})

it('自用资料 ZIP 的出处保留网页和同页所有选区，文稿正文文件不含定位原句', async () => {
  const { p, block } = data()
  const zip = unzipSync(await exportProject(p, false))
  const anchors = JSON.parse(strFromU8(zip['Drafts/1-工作稿-出处.json']))
  expect(anchors[0]).toMatchObject({ web: block.web, extraSources: block.extraSources, runId: 'r' })
  for (const ext of ['tex', 'bib']) {
    const body = strFromU8(zip['Drafts/1-工作稿.' + ext])
    expect(body).not.toContain('私密')
  }
  expect(zip['Drafts/1-工作稿.md']).toBeUndefined()
  expect(strFromU8(zip['Drafts/1-工作稿.tex'])).toContain('\\cite[p.~8]{refb}')
})
