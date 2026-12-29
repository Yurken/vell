import { expect, it } from 'vitest'
import { currentDraft } from '../../shared/model'
import { legacyBody } from './legacyTex'
import { legacyPapers } from './legacyBibliography'
import { legacyPlan } from './legacy'
import { decodeManifest, manifest } from './shared'

const paper = { title: 'A model', year: '2024', doi: '10.1000/test', pdfId: 'b'.repeat(64) }
const bib = '@article{Exact, title={A model}, year={2024}, doi={https://doi.org/10.1000/TEST}}'
const library = legacyPapers([paper])
const body = (main_tex: string, bibtex = bib) => legacyBody({ main_tex, bibtex }, library)

it('精确键名区分大小写，多键不能全部对应时保留原文，键冲突或书目不完整不猜测', () => {
  const result = body('甲\\cite{exact}，乙\\cite{Exact,unknown}，丙\\cite{Exact}。')!
  expect(result.blocks[0].text).toBe('甲\\cite{exact}，乙\\cite{Exact,unknown}，丙。')
  expect(result.blocks[0].referenceIds).toEqual([paper.pdfId])
  expect(result.unresolved).toBe(2)
  for (const input of [bib + '\n' + bib, bib.slice(0, -1), bib.replace('10.1000/TEST', '10.1000/other')]) {
    const literal = body('正文\\cite{Exact}', input)!
    expect(literal.blocks[0].text).toBe('正文\\cite{Exact}')
    expect(literal.refs).toEqual([])
  }
})

it('没有 DOI 时只接受唯一同题同年已入库的原件，重名、缺失和跨年均不关联', () => {
  const row = { main_tex: '甲\\cite{a}', bibtex: '@book{a,title={A model},year={2024}}' }
  expect(legacyBody(row, library)?.refs[0].id).toBe(paper.pdfId)
  for (const rows of [
    [paper, { ...paper, pdfId: 'e'.repeat(64) }],
    [{ ...paper, year: '2023' }],
    [{ ...paper, pdfId: '' }],
  ])
    expect(legacyBody(row, legacyPapers(rows))?.refs).toEqual([])
})

it('不解析注释、示例代码、转义命令和宏定义；题名支持嵌套与短标题', () => {
  const raw = [
    '\\newcommand{\\Demo}{\\cite{Exact}}',
    '\\section[短题]{模型 {A}}',
    '% \\section{假标题} \\cite{Exact}',
    '\\verb|\\cite{Exact}|',
    '\\begin{verbatim}\\section{示例}\\cite{Exact}\\end{verbatim}',
    '\\\\cite{Exact}',
  ].join('\n')
  const parsed = body(raw)!
  expect(parsed.sections).toBe(1)
  expect(parsed.links).toBe(0)
  expect(parsed.blocks[1]).toMatchObject({ section: true, text: '模型 {A}' })
  expect(parsed.blocks[2].text).toContain('\\section{示例}')
  expect(body('\\begin{document}\\section{未结束}')).toBeUndefined()
})

it('恢复时拒绝损坏、重复或伪造页码的题录 ID', () => {
  const plan = legacyPlan({
    edition: 'com.researchcopilot.desktop',
    token: 'local',
    counts: {},
    bytes: 1,
    rows: { writing_drafts: [{ id: 'd', main_tex: '正文' }] },
  })
  const raw = JSON.parse(manifest(plan))
  const block = currentDraft(raw.projects[0]).blocks[0]
  for (const value of [[], ['p'], [paper.pdfId, paper.pdfId], [{ paperId: paper.pdfId, page: 1 }]]) {
    Object.assign(block, { referenceIds: value })
    expect(() => decodeManifest(JSON.stringify(raw))).toThrow()
  }
})
