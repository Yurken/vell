import { describe, expect, it } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { undo } from '../writing/shared'
import { parseBibliography, parseCrossref } from './bibliography'
import { addCandidates, pairPdf, previewRecords, screen } from './records'
import { effectiveSelection, updateCell } from './shared'
import { findings, updateReview, writeSurvey } from './survey'

const ris = [
  'TY  - JOUR',
  'T1  - An example',
  'Y1  - 2022/10/11',
  'A1  - Lin',
  'A1  - Lee',
  'N2  - First',
  '   second.',
  'DO  - https://doi.org/10.7777/KEY',
  'KW  - Test',
  'KW  - Example',
  'ER  -',
].join('\r\n')
const book = parseBibliography(ris)[0]

describe('发现与筛选', () => {
  it('保留 RIS 多位作者、多行摘要和标签', () => {
    expect(book).toEqual({
      title: 'An example',
      year: '2022',
      authors: 'Lin; Lee',
      doi: '10.7777/KEY',
      abstract: 'First second.',
      tags: 'Test，Example',
    })
  })
  it('逐条处理 BibTeX 嵌套、引号、转义、宏和日期', () => {
    const refs = parseBibliography(
      [
        '@comment{abc}',
        '@string{prefix="A, B "}',
        '@article{abc,title=prefix # "{C} and {D}", date={2025-12}, author={李 and 王}, doi={10.0000/test},',
        'abstract={Data {a, b} \\& 90\\%},}',
        '@misc(key, title={Another}, year=2022)',
      ].join('\n'),
    )
    expect(refs).toHaveLength(2)
    expect(refs[0]).toMatchObject({
      title: 'A, B C and D',
      year: '2025',
      authors: '李 and 王',
      doi: '10.0000/test',
      abstract: 'Data a, b & 90%',
    })
    expect(refs[1]).toMatchObject({ title: 'Another', year: '2022' })
  })
  it('拒绝不完整或无法识别的书目', () => {
    expect(() => parseBibliography('@article{key,title={unfinished}')).toThrow('格式不完整')
    expect(() => parseBibliography('hello')).toThrow('未识别')
  })
  it('解析 Crossref 为纯文本书目，没有摘要时保留缺失状态', () => {
    const refs = parseCrossref(
      JSON.stringify({
        message: {
          items: [
            {
              title: ['A &amp; B'],
              author: [{ given: 'W.', family: 'Lin' }],
              DOI: '10.0000/AB',
              issued: { 'date-parts': [[2025]] },
              abstract: '<jats:p>Summary</jats:p>',
            },
            { title: ['No abstract'] },
          ],
        },
      }),
    )
    expect(refs[0]).toMatchObject({ title: 'A & B', authors: 'W. Lin', abstract: 'Summary', year: '2025' })
    expect(refs[1].abstract).toBe('')
    expect(() => parseCrossref('{}')).toThrow('Crossref')
  })
  it('优先匹配 DOI，题名和年份相同但 DOI 冲突时保留，项目内人工修改不被静默覆盖', () => {
    const p = createProject('Test')
    p.papers.push({ ...createPaper('a', 'Title.pdf', 20), title: '手工改名', doi: '10.7777/key' })
    expect(previewRecords(p, [book])[0].status).toBe('paper')
    expect(addCandidates(p, [book])).toBe(0)
    expect(p.papers[0].title).toBe('手工改名')
    p.papers = []
    expect(
      addCandidates(p, [
        book,
        { ...book, title: 'An - EXAMPLE', doi: '' },
        { ...book, doi: '10.1234/new' },
        { ...book, year: '2023', doi: '' },
      ]),
    ).toBe(3)
    expect(previewRecords(p, [book])[0].status).toBe('candidate')
  })
  it('排除理由必填，重新纳入后可用 PDF 替换书目，保留手填字段和对比选择', () => {
    const p = createProject('Test')
    addCandidates(p, [book])
    const id = p.candidates![0].id
    p.comparisonIds = [id]
    expect(screen(p, id, { status: 'excluded', reason: ' ' })).toBe(false)
    expect(screen(p, id, { status: 'excluded', reason: '不同领域' })).toBe(true)
    expect(effectiveSelection(p).size).toBe(0)
    screen(p, id, { status: 'included', reason: '核查后纳入' })
    p.comparisonIds = [id]
    const paper = {
      ...createPaper('a', 'default.pdf', 15),
      title: '人工标题',
      method: '原对比字段',
      doi: '10.7777/other',
    }
    p.papers.push(paper)
    const file = { id: 'a', name: 'x.pdf', size: 15 }
    expect(pairPdf(p, id, file)).toContain('DOI 不一致')
    paper.doi = ''
    expect(pairPdf(p, id, file)).toBe('')
    expect(p.papers).toHaveLength(1)
    expect(p.papers[0]).toMatchObject({
      title: '人工标题',
      method: '原对比字段',
      abstract: book.abstract,
      doi: book.doi,
      screening: { status: 'included' },
    })
    expect(p.comparisonIds).toEqual(['a'])
    expect(p.candidates).toEqual([])
  })
})

function verified() {
  const p = createProject('项目')
  for (const id of ['a', 'b']) {
    const paper = createPaper(id, id + '.pdf', 123)
    p.papers.push(paper)
    updateCell(paper, 'result', '结论 ' + id, { paperId: id, page: 7, quote: '原文 ' + id }, true)
    updateReview(p, id, 'result', { selected: true })
  }
  return p
}

describe('可回溯综述', () => {
  it('未经核对、没有原文或已排除的单元格不进入正文，修改后保留历史和预览文字', () => {
    const p = verified()
    const source = p.papers[0].evidence!.result
    updateReview(p, 'a', 'result', { paragraph: '手工修改' })
    updateCell(p.papers[0], 'result', '修改表格', source)
    updateCell(p.papers[1], 'method', '无出处', undefined, true)
    expect(p.papers[0].checks?.result?.history?.[0]).toMatchObject({
      text: '结论 a',
      paragraph: '手工修改',
      source,
    })
    expect(findings(p).map((r) => r.text)).toEqual(['结论 b'])
    screen(p, 'b', { status: 'excluded', reason: '全文不相关' })
    expect(findings(p)).toEqual([])
  })
  it('新建和追加均保留独立原文，可一次撤销整组，追加前留版本', () => {
    const p = verified(),
      d = currentDraft(p)
    d.blocks[0].text = '旧段落'
    const preview = findings(p)
    expect(writeSurvey(p, preview, d.id, '')).toBe(true)
    expect(d.blocks.map((b) => b.source?.paperId)).toEqual([undefined, 'a', 'b'])
    expect(d.versions[0].blocks.map((b) => b.text)).toEqual(['旧段落'])
    undo(d)
    expect(d.blocks.map((b) => b.text)).toEqual(['旧段落'])
    expect(writeSurvey(p, preview, 'new', '现状综述')).toBe(true)
    expect(currentDraft(p).blocks).toHaveLength(2)
    expect(currentDraft(p).title).toBe('现状综述')
    p.papers[0].evidence!.result!.page = 9
    expect(currentDraft(p).blocks[0].source?.page).toBe(7)
    undo(currentDraft(p))
    expect(currentDraft(p).blocks[0].text).toBe('')
  })
  it('拒绝失效预览，不能通过撤销清除二次编辑的段落', () => {
    const p = verified()
    const stale = findings(p)
    updateReview(p, 'a', 'result', { paragraph: '修订意见' })
    expect(writeSurvey(p, stale, 'new', 'x')).toBe(false)
    expect(writeSurvey(p, findings(p), 'new', 'x')).toBe(true)
    const d = currentDraft(p)
    d.blocks[1].text = '人工调整'
    undo(d)
    expect(d.blocks[1].text).toBe('人工调整')
  })
})
