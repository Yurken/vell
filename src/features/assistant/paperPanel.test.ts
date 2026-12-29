import { expect, it } from 'vitest'
import { createProject, paperTab, type StudyRecord } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { paperPanel } from './paperPanel'

function fixture() {
  const project = createProject('综述')
  const first = createPaper('first', '同题.pdf', 128)
  const second = createPaper('second', '同题.pdf', 256)
  project.papers = [first, second]
  return { project, first, second }
}

it('待筛文献沿用库内排序，全文和候选分别定位，排除已经筛选的条目', () => {
  const { project, first, second } = fixture()
  first.year = '2021'
  second.screening = { status: 'included', reason: '符合要求' }
  const candidate = {
    id: 'abstract',
    title: '摘要',
    year: '2024',
    authors: '林',
    tags: '',
    doi: '',
    abstract: '结果',
  }
  project.candidates = [
    candidate,
    { ...candidate, id: 'excluded', screening: { status: 'excluded', reason: '重复' } },
  ]
  project.librarySort = 'year-desc'
  const { rows } = paperPanel(project, 'pendingPapers')
  expect(rows).toMatchObject([
    {
      title: '摘要',
      detail: '仅摘要 · 2024 · 林',
      target: { hit: { tab: 'papers', candidateId: 'abstract' } },
    },
    { title: '同题', target: { place: { tab: paperTab(first.id) } } },
  ])
  project.librarySort = 'year-asc'
  expect(paperPanel(project, 'pendingPapers').rows.map((r) => r.id)).toEqual([rows[1].id, rows[0].id])
})

it('按保存时间列出有效研读，跨文献同名记录保持独立，点击可还原具体研读', () => {
  const { project, first, second } = fixture()
  const record: StudyRecord = {
    id: 'study',
    paperId: first.id,
    task: '翻译',
    language: '英语',
    start: 7,
    count: 2,
    text: '译文',
    created: 10,
  }
  first.studies = [record, { ...record, id: 'invalid', start: 0 }]
  second.studies = [record, { ...record, paperId: second.id, text: '下一份译文', created: 20 }]
  const { rows } = paperPanel(project, 'studies')
  expect(rows).toMatchObject([
    { target: { hit: { tab: paperTab(second.id), studyId: 'study' } } },
    { target: { hit: { tab: paperTab(first.id), studyId: 'study' } } },
  ])
  expect(rows[0].id).not.toBe(rows[1].id)
  expect(rows[1].detail).toContain('翻译 · 英语 · 第 7–8 页')
})

it('仅列当前 PDF 的标注，按页分组，保留文本选区、框选位置和整页备注', () => {
  const { project, first, second } = fixture()
  const page = { paperId: first.id, page: 8, quote: '' }
  const quote = { ...page, page: 7, quote: '原句', start: 9, end: 11 }
  const region = { ...page, rect: { x: 0, y: 0, w: 0.2, h: 0.1 } }
  first.annotations = [
    { id: 'page', source: page, note: '核对' },
    { id: 'quote', source: quote, note: '注意条件', kind: 'underline' },
    { id: 'area', source: region, note: '' },
    { id: 'wrong', source: { ...page, paperId: second.id }, note: '无效来源' },
  ]
  project.view = paperTab(first.id)
  const before = structuredClone(project)
  expect(paperPanel(project, 'marks').rows).toMatchObject([
    { title: '注意条件', group: '第 7 页', detail: '下划线 · 原句', target: { source: quote } },
    { title: '核对', group: '第 8 页', detail: '整页备注', target: { source: page } },
    { title: '框选', group: '第 8 页', target: { source: region } },
  ])
  expect(project).toEqual(before)
  project.view = paperTab(second.id)
  expect(paperPanel(project, 'marks').rows).toEqual([])
})

it('只给参与对比的全文列出缺项，区分待填和缺出处，定位单元格不改变勾选', () => {
  const { project, first, second } = fixture()
  project.view = 'matrix'
  project.comparisonIds = [first.id]
  const source = { paperId: first.id, page: 7, quote: '模型结构' }
  first.evidence = { method: source, result: { ...source, paperId: second.id } }
  first.method = '有出处'
  first.result = '尚无对应原文'
  const before = structuredClone(project)
  const { rows } = paperPanel(project, 'gaps')
  expect(rows).toMatchObject([
    {
      title: '数据集 · 待填写',
      target: { hit: { tab: 'matrix', matrixCell: { paperId: first.id, field: 'dataset' } } },
    },
    {
      title: '结果 · 待补出处',
      target: { hit: { tab: 'matrix', matrixCell: { paperId: first.id, field: 'result' } } },
    },
  ])
  expect(rows[0].target).not.toHaveProperty('hit.comparisonId')
  expect(paperPanel(project, 'evidence').rows).toMatchObject([
    { title: '方法 · 第 7 页 · 待核对', target: { source } },
  ])
  expect(project).toEqual(before)
  second.screening = { status: 'excluded', reason: '主题不符' }
  project.comparisonIds = []
  expect(paperPanel(project, 'gaps').rows).toEqual(rows)
})

it('已有依据区分同题文献，支持框选，证据关系按所选文献和关键词双向定位', () => {
  const { project, first, second } = fixture()
  const figure = { paperId: second.id, page: 2, quote: '', rect: { x: 0, y: 0, w: 0.3, h: 0.2 } }
  first.method = '基线'
  first.evidence = { method: { paperId: first.id, page: 1, quote: '方法一' } }
  second.result = '新结果'
  second.evidence = { result: figure }
  second.checks = { result: { checked: true, modified: 10 } }
  const { rows } = paperPanel(project, 'evidence')
  expect(rows[0].group).not.toBe(rows[1].group)
  expect(rows[1]).toMatchObject({
    title: '结果 · 第 2 页 · 已核对',
    detail: '新结果',
    target: { source: figure },
  })
  project.view = 'evidence'
  project.evidenceFilter = second.id
  project.comparisonIds = [first.id]
  expect(paperPanel(project, 'origins').rows).toMatchObject([
    { detail: '新结果', target: { source: figure } },
  ])
  expect(paperPanel(project, 'usages').rows).toMatchObject([
    { target: { hit: { tab: 'matrix', matrixCell: { paperId: second.id, field: 'result' } } } },
  ])
  project.evidenceQuery = '基线'
  expect(paperPanel(project, 'origins').rows).toEqual([])
  expect(paperPanel(project, 'usages').rows).toEqual([])
})

it('空项目的各类列表给出空状态', () => {
  const project = createProject('空白')
  for (const mode of ['pendingPapers', 'studies', 'marks', 'gaps', 'evidence'] as const) {
    expect(paperPanel(project, mode)).toEqual({ rows: [], empty: expect.stringMatching(/\S/) })
  }
})
