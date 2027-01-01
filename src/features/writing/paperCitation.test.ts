import { expect, it } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { addManuscript } from './importText'
import { restoreDraft } from './shared'
import { insertTexCitation, prepareTexCitation } from './texCitation'
import { importTexProject, readTexFile, updateTexFile } from './texFiles'
import { texPaperUses } from './texLinks'
import { draftFileText } from './texWriter'
import { compileManuscript } from './useCompile'

function fixture(bibliography = '\\bibliography{refs,more}') {
  const p = createProject('研究')
  const article = {
    ...createPaper('a'.repeat(64), 'private.pdf', 24),
    authors: 'Li, Ming and Wu, Yuan',
    year: '2025',
    title: 'A&B 30% {Study}',
    doi: '10.1234/test_1',
    tags: '私有标签',
    abstract: '私有摘要',
    method: '私人笔记',
  }
  p.papers.push(article)
  const main = [
    '\\documentclass{article}',
    '\\begin{document}',
    'Article.',
    '\\input{parts/intro}',
    '% \\bibliography{other}',
    '\\verb|\\bibliography{other}|',
    bibliography,
    '\\end{document}',
  ].join('\n')
  const chapter = 'Baseline\\cite[p.~2]{li2025}. Next. \\cite{Li2025-2}.'
  const bib = '% user text\n@article{li2025,title={Prior},author={Fox},year=2023}'
  const files = [
    { name: 'main.tex', text: main },
    { name: 'parts/intro.tex', text: chapter },
    { name: 'refs.bib', text: bib },
    { name: 'more.bib', text: '% keep this comment' },
    { name: 'other.bib', text: '' },
  ]
  addManuscript(p, importTexProject(files), 'Results')
  const draft = currentDraft(p)
  const args = { fileName: 'parts/intro.tex', paperId: article.id, afterText: 'Baseline' }
  const apply = (changes: Partial<typeof args> & { citationKey?: string; bibFile?: string } = {}) =>
    insertTexCitation(p, draft, { ...args, ...changes })
  return { p, draft, article, main, chapter, bib, args, apply }
}

it('精确预览新增条目与合并位置，保留原键、隐私、未解析引用和原有选项，版本同时恢复两处', async () => {
  const { p, draft, main, chapter, bib, article, args, apply } = fixture()
  const before = structuredClone(draft)
  const target = { fileName: args.fileName, paperId: args.paperId, expected: chapter, position: 8 }
  const preview = prepareTexCitation(p, draft, target)
  expect(preview.plan?.files).toEqual(['refs.bib', 'more.bib'])
  expect(preview.command).toBe('\\cite[p.~2]{li2025,Li2025-3}')
  expect(draft).toEqual(before)
  expect(() => insertTexCitation(p, draft, target)).toThrow(/请选择新增/)
  expect(() => apply()).toThrow(/bibFile/)
  expect(draft).toEqual(before)
  const done = insertTexCitation(p, draft, { ...target, bibFile: 'refs.bib' }, preview)
  expect(done).toMatchObject({
    paperId: article.id,
    citationKey: 'Li2025-3',
    bibFile: 'refs.bib',
    added: true,
    merged: true,
  })
  const updated = readTexFile(draft, 'refs.bib')
  expect(updated.startsWith(bib + '\n\n')).toBe(true)
  expect(updated).toContain('A\\&B 30\\% \\{Study\\}')
  expect(updated).not.toMatch(/私有|私人|private\.pdf|a{64}/)
  expect(readTexFile(draft, args.fileName)).toBe(chapter.replace('li2025}', 'li2025,Li2025-3}'))
  expect(draftFileText(p, draft)).toBe(main)
  expect(draft.versions).toHaveLength(1)
  expect(restoreDraft(draft.versions[0]).texProject).toEqual(before.texProject)
  expect(apply({ fileName: 'main.tex', afterText: 'Article' })).toMatchObject({
    added: false,
    citationKey: 'Li2025-3',
  })
  expect(readTexFile(draft, 'refs.bib')).toBe(updated)
  expect(texPaperUses(p, article.id).map((x) => x.fileName)).toEqual(['main.tex', args.fileName])
  expect((await compileManuscript(p, draft)).latex).toContain('\\bibitem{Li2025-3}')
})

it('只接受显式关联的本稿书目，支持嵌套章节和 biblatex，主稿追加不丢失附属文件', () => {
  for (const declaration of ['\\addbibresource[location=local]{more.bib}', '\\input{parts/end}']) {
    const { p, draft, main, apply, bib } = fixture(declaration)
    updateTexFile(draft, 'parts/end.tex', '\\bibliography{more}')
    const prior = structuredClone(draft)
    for (const bibFile of ['refs.bib', 'other.bib', '../more.bib', 'main.tex'])
      expect(() => apply({ bibFile })).toThrow(/关联/)
    expect(draft).toEqual(prior)
    expect(apply({ fileName: 'main.tex', afterText: 'Article', bibFile: 'more.bib' })).toMatchObject({
      added: true,
    })
    expect(draftFileText(p, draft)).toBe(main.replace('Article.', 'Article\\cite{Li2025-3}.'))
    expect(readTexFile(draft, 'more.bib')).toContain('% keep this comment\n\n@misc{Li2025-3,')
    expect(readTexFile(draft, 'refs.bib')).toBe(bib)
  }
})

it('同名异 DOI、题名歧义、重复键、重复 DOI、无效书目与缺失来源均不产生半次修改', () => {
  for (const text of [
    '@book{known,title={A&B 30% Study},year={2025},doi={10.1234/other}}',
    '@book{known,title={A&B 30% Study}}',
    '@book{li2025,doi={10.1234/test_1}}',
    '@book{one,doi={10.1234/test_1}} @book{two,doi={10.1234/test_1}}',
    '@book{bad,title={oops}',
  ]) {
    const { draft, apply } = fixture()
    updateTexFile(draft, 'more.bib', text, '% keep this comment')
    const before = structuredClone(draft)
    expect(() => apply({ bibFile: 'refs.bib' })).toThrow()
    expect(draft).toEqual(before)
  }
  const { p, draft, article, apply } = fixture()
  const before = structuredClone(draft)
  p.papers.push({ ...article, id: 'other' })
  expect(() => apply({ bibFile: 'refs.bib' })).toThrow(/唯一/)
  p.papers.length = 0
  expect(() => apply({ bibFile: 'refs.bib' })).toThrow(/原文/)
  expect(draft).toEqual(before)
})

it('确认前书目元数据变化、命令在注释内及不唯一的位置不留版本或孤立条目', () => {
  const { p, draft, article, apply, args, chapter } = fixture()
  const before = structuredClone(draft)
  const target = {
    fileName: args.fileName,
    paperId: article.id,
    bibFile: 'refs.bib',
    position: 8,
    expected: chapter,
  }
  const preview = prepareTexCitation(p, draft, target)
  article.authors = 'Li, Wen'
  expect(() => insertTexCitation(p, draft, target, preview)).toThrow(/已变化/)
  expect(() => apply({ bibFile: 'refs.bib', afterText: 'cite' })).toThrow(/一次/)
  expect(() => apply({ bibFile: 'refs.bib', fileName: 'main.tex', afterText: '% ' })).toThrow(/注释/)
  expect(draft).toEqual(before)
})

it('新键避开现有的 nocite 声明，仍能优先沿用用户定义的书目键', () => {
  const { draft, article, apply } = fixture('\\nocite{paper}\\bibliography{refs}')
  Object.assign(article, { bibKey: 'Paper' })
  expect(apply({ bibFile: 'refs.bib' }).citationKey).toBe('Paper-2')
  expect(readTexFile(draft, 'refs.bib')).toContain('@misc{Paper-2,')
})
