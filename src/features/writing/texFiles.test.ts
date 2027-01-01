import { test, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { createProject, currentDraft } from '../../shared/model'
import { addManuscript } from './importText'
import { importTexProject, updateTexFile, validTexProject } from './texFiles'
import { referenceIndexForTex } from './texReferences'
import { insertTexCitation } from './texCitation'
import { previewSource } from './texPreview'
import { compileManuscript } from './useCompile'
import { exportProject, exportDraft } from '../tools/exportProject'
import { readList } from '../tools/packageFormat'
import { asTex, draftFileText } from './texWriter'

const main = String.raw`\documentclass{article}
\begin{document}
\input{sections/intro}
\include{result}
\bibliographystyle{plain}
\bibliography{papers,more}
\end{document}`
function example() {
  const p = createProject('测试')
  const files = [
    { name: 'sections/intro.tex', text: '% \\input{skip}\nText \\cite[p. 3]{alpha,beta}.' },
    { name: 'result.tex', text: 'Results \\cite{alpha}' },
    { name: 'papers.bib', text: '@article{alpha,title={{A} title},author={Author},year=2025}' },
    { name: 'more.bib', text: '@book{beta,title={Book}}' },
    { name: 'paper.tex', text: main },
  ]
  const data = importTexProject(files)
  addManuscript(p, data, 'Example')
  return { p, d: currentDraft(p), files }
}
test('主稿与子文件按原文插入，已有可选参数的引用和空引用保持原命令', () => {
  const { p, d } = example()
  insertTexCitation(p, d, {
    fileName: 'paper.tex',
    citationKey: 'alpha',
    afterText: '\\input{sections/intro}',
  })
  expect(() =>
    insertTexCitation(p, d, {
      fileName: 'paper.tex',
      citationKey: 'alpha',
      afterText: '\\input{sections/intro}',
    }),
  ).toThrow(/此处已引用/)
  expect(draftFileText(p, d)).toBe(main.replace('intro}', 'intro}\\cite{alpha}'))
  expect(d.versions).toHaveLength(1)
  updateTexFile(d, 'chapter.tex', 'Result \\citep[see][p.~3]{alpha}. Next \\cite{}.')
  const add = (citationKey: string, afterText: string) =>
    insertTexCitation(p, d, { fileName: 'chapter.tex', citationKey, afterText })
  expect(add('beta', '{alpha}').merged).toBe(true)
  expect(add('alpha', 'Next \\cite{').merged).toBe(true)
  expect(() => add('alpha', '{alpha,beta}')).toThrow(/此处已引用/)
  expect(draftFileText(p, d, 'chapter.tex')).toBe(
    'Result \\citep[see][p.~3]{alpha,beta}. Next \\cite{alpha}.',
  )
  expect(d.versions).toHaveLength(3)
})

test('引用不能覆盖书目、示例、注释或已更改的选区，失败不留版本', () => {
  const { p, d } = example()
  updateTexFile(
    d,
    'chapter.tex',
    'Text. Text. % Comment\n\\verb|Example|\n\\begin{verbatim}Code\\end{verbatim}\n\\cite{missing}',
  )
  const entry = referenceIndexForTex(p, d).entries.find((r) => r.key === 'alpha')!
  const add = (afterText: string, citationKey = 'alpha', fileName = 'chapter.tex') =>
    insertTexCitation(p, d, { fileName, citationKey, afterText })
  const before = structuredClone(d)
  for (const at of ['absent', 'Text.', 'Comment', 'Example', 'Code']) expect(() => add(at)).toThrow()
  for (const key of ['missing', 'alpha}\\input{bad']) expect(() => add('Text. Text.', key)).toThrow()
  expect(() => add('title', 'alpha', 'papers.bib')).toThrow()
  expect(() => add('Text', 'alpha', '../chapter.tex')).toThrow()
  expect(() => add('{article}', 'alpha', 'paper.tex')).toThrow()
  expect(() =>
    insertTexCitation(p, d, {
      fileName: 'chapter.tex',
      citationKey: 'alpha',
      entry,
      expected: 'old',
      position: 1,
    }),
  ).toThrow(/已变化/)
  expect(d).toEqual(before)
  updateTexFile(d, 'dup.bib', '@book{alpha,title={Different}}')
  expect(() => add('Text. Text.')).toThrow(/唯一/)
  expect(d.versions).toHaveLength(0)
})

test('多文件主稿和章节按源码定位引用，按顺序预览并原样打包', async () => {
  const { p, d, files } = example()
  const refs = referenceIndexForTex(p, d)
  expect(refs.entries.map((r) => [r.key, r.title, r.uses.length])).toEqual([
    ['alpha', 'A title', 2],
    ['beta', 'Book', 1],
  ])
  expect(refs.entries[0].uses[0].file).toBe('sections/intro.tex')
  const compiled = await compileManuscript(p, d)
  expect(compiled.latex).toContain('Results \\cite{alpha}')
  expect(compiled.latex).toContain('\\bibitem{alpha} Author. A title. 2025')
  expect(compiled.latex).not.toMatch(/\\bibliography|\\include\{/)
  expect(asTex(p, d)).toBe(main)
  const zip = unzipSync(await exportDraft(p, d, true))
  for (const f of files) expect(strFromU8(zip[f.name])).toBe(f.text)
  const project = unzipSync(await exportProject(p, false))
  const index = readList(project.SHA256SUMS)
  expect([...index.keys()]).toContain('Drafts/2-Example/sections/intro.tex')
})
test('添加书目不影响普通段落转义，写入项目命令后可直接预览', async () => {
  const p = createProject('排版')
  const d = currentDraft(p)
  d.blocks[0].text = 'A & B 占 50%'
  const before = asTex(p, d)
  updateTexFile(d, 'notes.bib', '@book{a,title={Example}}')
  expect(asTex(p, d)).toBe(before)
  expect((await compileManuscript(p, d)).latex).toBeUndefined()
  d.blocks[0].text = '\\cite{a}\n\\bibliography{notes}'
  expect((await compileManuscript(p, d)).latex).toContain('\\bibitem{a}')
})
test('内联书目、章节引用和缺失项可区分，注释和代码样例不计入引用', () => {
  const { p, d } = example()
  updateTexFile(
    d,
    'more.tex',
    String.raw`\begin{thebibliography}{1}
\bibitem[2019]{book} Text 2019
\end{thebibliography}
\cite{book,missing}
% \cite{ghost}
\begin{verbatim}\cite{example}\end{verbatim}`,
  )
  const result = referenceIndexForTex(p, d)
  expect(result.entries.find((r) => r.key === 'book')).toMatchObject({ file: 'more.tex', title: 'Text 2019' })
  expect(result.entries.find((r) => r.missing)?.key).toBe('missing')
  expect(result.entries).toHaveLength(4)
  updateTexFile(d, 'empty.bib', '@article{unfinished')
  expect(referenceIndexForTex(p, d).warnings.join('')).toContain('empty.bib')
})
test('文件名不得越界或覆盖已有文件，循环和缺失引用不读取磁盘', () => {
  const { d } = example()
  for (const name of ['../p.tex', '/p.tex', 'a\\b.tex', 'bad.js', 'PAPER.tex', 'more.BIB', 'con.tex']) {
    expect(() => updateTexFile(d, name, 'x')).toThrow()
  }
  expect(validTexProject({ main: 'doc.tex', files: [{ name: '../outside.bib', text: 'x' }] })).toBe(false)
  expect(() => updateTexFile(d, 'result.tex', undefined, 'stale')).toThrow()
  expect(() => previewSource(d, '\\input{../outside}')).toThrow(/找不到/)
  updateTexFile(d, 'one.tex', '\\input{two}')
  updateTexFile(d, 'two.tex', '\\input{one}')
  expect(() => previewSource(d, '\\input{one}')).toThrow(/循环/)
  expect(() => previewSource(d, '\\bibliography{other}')).toThrow(/other.bib/)
})
