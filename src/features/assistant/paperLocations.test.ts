import { expect, it } from 'vitest'
import { createProject, type Source } from '../../shared/model'
import { matrixRequest } from '../library/matrixRequest'
import { createPaper } from '../workspace/shared'
import type { Material } from './materialScope'
import { locatePapers, readLocation } from './paperLocations'

function fixture() {
  const project = createProject('本机项目')
  const paper = createPaper('private-pdf-id', '方法.pdf', 42)
  project.papers.push(paper)
  const source: Source = { paperId: paper.id, page: 7, quote: '选中的原句', start: 11, end: 16 }
  return { project, paper, source }
}

it('当前页和选区仅传位置，读取选区不扩大为整页', () => {
  const { project, paper, source } = fixture()
  const page = { number: 7, title: paper.title, text: '相邻内容和选中的原句' }
  const { locations } = locatePapers(project, [], page, source)
  expect(locations[0].locator).toEqual({
    id: 'L1',
    title: '方法',
    page: 7,
    selection: true,
    start: 11,
    end: 16,
  })
  const read = readLocation(locations, { id: 'L1' })
  expect(read.result.text).toBe(source.quote)
  expect(JSON.stringify(read.result)).not.toMatch(/private-pdf-id|相邻内容/)
  expect(read.sources).toEqual([source])
  const current = { paperId: paper.id, page: 7, quote: '' }
  const full = locatePapers(project, [], page, current)
  expect(full.locations[0].locator).toEqual({ id: 'L1', title: '方法', page: 7 })
  expect(readLocation(full.locations, { id: 'L1' }).result.text).toBe(page.text)
})

it('混选文字、图片和 PDF 时，阅读进度对应原始选择位置，图片不计入工具读取', () => {
  const { project } = fixture()
  const { order } = locatePapers(project, [
    { id: 'a', label: '方法.tex', text: '正文' },
    { id: 'b', label: '图.png', text: '', image: 'image' },
    { id: 'c', label: '附录.pdf', text: '附录', pdfPage: 3, external: true },
    { id: 'd', label: '文献.bib', text: '参考文献' },
  ])
  expect(order).toEqual([2, 0, 3])
})

it('手动选择的项目与临时 PDF 按选择顺序编号，临时文件不伪造项目引用', () => {
  const { project, paper } = fixture()
  const study = ['首页正文', '第二页正文'].map((text, i) => ({
    source: { paperId: paper.id, page: i + 1, quote: '' },
    text,
    external: true,
    label: paper.title,
  }))
  const { locations, direct } = locatePapers(project, [
    ...study.map((m, i) => ({ ...m, id: 'study-' + i })),
    {
      id: paper.id + '-5',
      label: '方法 · 第 5 页',
      text: '项目页正文',
      source: { paperId: paper.id, page: 5, quote: '' },
      external: true,
    },
    {
      id: 'private-file-id-3',
      label: '/private/folder/补充.pdf · 第 3 页',
      text: '临时页正文',
      external: true,
      pdfPage: 3,
    },
  ])
  expect(direct).toEqual([])
  expect(locations.map((l) => l.locator)).toEqual([
    { id: 'L1', title: '方法', page: 1 },
    { id: 'L2', title: '方法', page: 2 },
    { id: 'L3', title: '方法', page: 5 },
    { id: 'L4', title: '补充.pdf', page: 3 },
  ])
  expect(readLocation(locations, { id: 'L2' }).result.text).toBe('第二页正文')
  expect(readLocation(locations, { id: 'L3' }).sources).toEqual([{ paperId: paper.id, page: 5, quote: '' }])
  expect(readLocation(locations, { id: 'L4' }).sources).toBeUndefined()
})

it('原句与对比项保留编号，笔记改写、转录和实验结果仍使用用户提供的材料', () => {
  const { project, source } = fixture()
  const matrix = matrixRequest([source, { ...source, page: 9, quote: '次要实验条件' }])
  const ordinary: Material[] = [
    { id: 'note', label: '笔记', text: '读者分析', source },
    { id: 'ocr', label: '识别', text: '用户校对', source: { ...source, quote: '' }, captureOrigin: 'ocr' },
    { id: 'run', label: '实验', text: '实测结果', source, runId: 'run-id' },
    { id: 'file', label: '普通.txt · 第 3 页', text: '无关材料', external: true },
  ]
  const { locations, direct } = locatePapers(project, [
    { id: 'excerpt', label: '笔记 · ' + source.quote, text: source.quote, source },
    ...ordinary,
    { id: 'comparison', ...matrix.materials[1] },
  ])
  expect(direct).toEqual(ordinary)
  expect(locations).toHaveLength(2)
  expect(locations[1].locator).toMatchObject({ id: 'L2', title: '文献 1', page: 9, code: 'E2' })
  expect(JSON.stringify(locations.map((l) => l.locator))).not.toMatch(/private|原句|实验条件/)
  expect(readLocation(locations, { id: 'L2' }).result.text).toBe('次要实验条件')
})

it('拒绝冒用文献编号、额外参数、越界页和不合法偏移', () => {
  const { project, paper } = fixture()
  const { locations } = locatePapers(project, [], { number: 7, title: paper.title, text: '读📖书' })
  for (const args of [
    {},
    { id: paper.id },
    { id: 'L2' },
    { id: 'L01' },
    { id: 'L1', page: 9 },
    ...[-1, 2, 4, 0.5, '0', null, Infinity].map((offset) => ({ id: 'L1', offset })),
  ])
    expect(() => readLocation(locations, args)).toThrow()
  expect(() => readLocation([], { id: 'L1' })).toThrow()
})

it('长文本分段读取不会切断字符或在出处中附带未读文字', () => {
  const { project, source } = fixture()
  const text = '\u0001'.repeat(6999) + '📖' + '末尾段落'
  const { locations } = locatePapers(project, [
    { id: 'long', label: '长选区', text, source: { ...source, quote: text, end: 11 + text.length } },
  ])
  const first = readLocation(locations, { id: 'L1' })
  expect(new TextEncoder().encode(JSON.stringify(first.result)).length).toBeLessThan(48 * 1024)
  expect(first.sources?.[0].quote).toBe(first.result.text)
  expect(first.result.nextOffset).toBe(6999)
  const last = readLocation(locations, { id: 'L1', offset: first.result.nextOffset })
  expect(first.result.text + last.result.text).toBe(text)
  expect(last.result.nextOffset).toBeNull()
})
