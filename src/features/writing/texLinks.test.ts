import { expect, it } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { readerReferences, referencePages } from '../reader/references'
import { createPaper, newNote } from '../workspace/shared'
import { referenceIndexForTex } from './texReferences'
import { texPaperUses } from './texLinks'

function fixture() {
  const p = createProject('评估')
  const paper = {
    ...createPaper('p', 'unrelated.pdf', 5),
    doi: '10.1234/alpha',
    title: '实验方法',
    year: '2025',
  }
  p.papers.push(paper)
  const draft = currentDraft(p)
  draft.blocks[0].text = '\\input{a}\n\\bibliography{refs}'
  const chapter = {
    name: 'a.tex',
    text: '% \\cite{key}\n先验\\citep[p.~9]{key,other}。\n\\nocite{key}\n复现\\cite{key}。 % 内部备注',
  }
  const bib = { name: 'refs.bib', text: '@book{key,title={Revised},doi={https://doi.org/10.1234/ALPHA}}' }
  draft.texProject = { main: 'doc.tex', files: [chapter, bib] }
  const lookup = () => referenceIndexForTex(p, draft).entries.find((e) => e.key === 'key')
  return { p, draft, paper, chapter, bib, lookup }
}

it('书目优先精确 DOI，拒绝同库多解、重复键、不同 DOI、缺少年份和仅键相同', () => {
  const { p, paper, bib, lookup } = fixture()
  expect(lookup()).toMatchObject({ paperId: paper.id, matchedBy: 'doi' })
  p.papers.push({ ...paper, id: 'also' })
  expect(lookup()?.paperId).toBeUndefined()
  p.papers.pop()
  const entry = '@book{key,title={实验方法},year={2025}}'
  bib.text = entry + '\n' + entry
  expect(lookup()?.paperId).toBeUndefined()
  bib.text = entry.replace('2025}', '2025},doi={10.1234/wrong}')
  expect(lookup()?.paperId).toBeUndefined()
  bib.text = entry
  expect(lookup()).toMatchObject({ paperId: paper.id, matchedBy: 'title-year' })
  p.papers.push({ ...paper, id: 'same-title', doi: '' })
  expect(lookup()?.paperId).toBeUndefined()
  p.papers.pop()
  bib.text = '@book{key,title={实验方法}}'
  expect(lookup()?.paperId).toBeUndefined()
  paper.bibKey = 'key'
  expect(lookup()?.paperId).toBeUndefined()
  bib.text = entry
  p.papers.length = 0
  expect(lookup()?.paperId).toBeUndefined()
  expect(() => texPaperUses(p, paper.id)).toThrow()
})

it('从 PDF 反查各文件的真实引用，排除注释与 nocite，不将印刷页码猜作 PDF 页码', () => {
  const { p, draft, paper, chapter } = fixture()
  p.notes.push(newNote('保留页码', { paperId: paper.id, page: 3, quote: '实验' }))
  draft.blocks[0].text += '\n参见\\cite{key}'
  const copy = structuredClone(p)
  const uses = texPaperUses(p, paper.id)
  expect(uses.map((u) => [u.fileName, u.occurrence])).toEqual([
    ['doc.tex', 1],
    ['a.tex', 1],
    ['a.tex', 2],
  ])
  expect(uses.map((u) => u.excerpt)).toEqual([
    '参见\\cite{key}',
    '先验\\citep[p.~9]{key,other}。',
    '复现\\cite{key}。',
  ])
  const rows = readerReferences(p, paper.id, 12)
  expect(referencePages(rows).map(([page, group]) => [page, group.length])).toEqual([
    [3, 1],
    [undefined, 3],
  ])
  const commands = rows
    .filter((r) => r.hit.texMatch?.name === chapter.name)
    .map(({ hit }) => {
      const { offset, length } = hit.texMatch!
      return chapter.text.slice(offset, offset + length)
    })
  expect(commands).toEqual(['\\citep[p.~9]{key,other}', '\\cite{key}'])
  expect(p).toEqual(copy)
  chapter.text = '修订稿仅保留\\cite{other}'
  expect(texPaperUses(p, paper.id)).toHaveLength(1)
})
