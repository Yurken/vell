import { expect, it } from 'vitest'
import { createProject, currentDraft, newBlock } from '../../shared/model'
import { undoChange } from './passage'
import { asTex } from './texWriter'
import { acceptTex, reviewTex } from './texChanges'
import { safeMath } from './texMath'
import { equationLabels, texParagraph } from './texSyntax'
import { compileManuscript } from './useCompile'

function scenario() {
  const p = createProject('实验')
  const d = currentDraft(p)
  const id = 'a'.repeat(64)
  d.frozenPapers = [{ id, title: '原研究', authors: 'Li', year: '2022', doi: '', bibKey: 'Li2022' }]
  d.blocks = [
    {
      ...newBlock('原文 $L_2$，见式 \\eqref{eq:loss}。'),
      source: { paperId: id, page: 4, quote: 'private' },
      referenceIds: [id],
    },
    { ...newBlock('$$x^2$$ {#eq:loss}'), referenceIds: [id] },
    newBlock('| 模型 | 指标 |\n| --- | ---: |\n| A & B | $x_i$ |\n| C | 20% |'),
    newBlock('章节', true),
  ]
  return { p, d, src: asTex(p, d) }
}

it('only emits bounded expressions with balanced macro arguments and valid scripts', () => {
  for (const text of [
    'x_{i}^2',
    '\\sum_{i=1}^{n}(x_i-y_i)^2',
    '\\frac{\\alpha}{\\sqrt{x}}',
    'x\\,y',
    '\\beta=0.2',
  ])
    expect(safeMath(text), text).toBe(true)
  for (const text of [
    'x^',
    'x_1_2',
    '^2',
    'x^^^^005cinput',
    '\\catcode',
    '\\input{bad}',
    '\\frac{x}',
    '\\write18{a}',
    'x%y',
    'x&y',
    '\\begin{a}',
    '{'.repeat(9) + 'x' + '}'.repeat(9),
    'x'.repeat(1025),
  ])
    expect(safeMath(text), text).toBe(false)
})

it('marks every block, renders inline, numbered and tabular material and distinguishes unpaged citations', async () => {
  const { p, d, src } = scenario()
  for (const block of d.blocks) expect(src).toContain('% vell:block=' + block.id + '\n')
  expect(src).toContain('原文 $L_2$，见式 \\eqref{eq:loss}。\\cite[p.~4]{Li2022}')
  expect(src).toContain('\\begin{equation}\\label{eq:loss}\nx^2\n\\end{equation}\\cite{Li2022}')
  expect(src).toContain('\\begin{tabular}{lr}\n\\toprule\n模型 & 指标 \\\\\n\\midrule')
  expect(src).toContain('A \\& B & $x_i$')
  expect(src).toContain('20\\% \\\\\n\\bottomrule')
  expect(src).not.toContain('private')
  const data = await compileManuscript(p, d)
  expect(data.blocks[0].cite).toEqual({ number: 1, page: 4 })
  expect(data.blocks[0].extraCites).toBeUndefined()
  expect(data.blocks[1].cite).toEqual({ number: 1, page: 0, unpaged: true })
  expect(JSON.stringify(data)).not.toContain('private')
})

it('falls back to literal text on unsafe input, malformed tables and duplicate references', () => {
  const { p, d } = scenario()
  d.title = '\\input{private}'
  d.blocks.push(
    newBlock('$$x$$ {#eq:loss}'),
    newBlock('$\\write18{x}$'),
    newBlock('$$x$$ {#eq:bad}\\input{draft}'),
    newBlock('| a | b |\n| --- | --- |\n| c |'),
  )
  const src = asTex(p, d)
  expect(src).not.toMatch(/\\(?:input|eqref|write|label)\b/)
  expect(src).toContain('\\$\\textbackslash{}write18\\{x\\}\\$')
  const labels = equationLabels(d.blocks)
  expect(texParagraph(d.blocks[0], labels).issue).toContain('重复')
  expect(texParagraph(d.blocks[1], labels).issue).toContain('重复')
  expect(texParagraph(d.blocks.at(-1)!, labels).issue).toContain('表格')
})

it('reviews external edits individually and keeps anchors, block identity and an undoable version', () => {
  const { p, d, src } = scenario()
  const before = structuredClone(d.blocks)
  const modified =
    src.replace('原文 $L_2$', '修订 $x_i^2$').replace('x^2', 'x^3').replaceAll('\n', '\r\n') + '\r\n'
  const review = reviewTex(p, d, modified)
  expect(review.changes.map((c) => c.next)).toEqual([
    '修订 $x_i^2$，见式 \\eqref{eq:loss}。',
    '$$x^3$$ {#eq:loss}',
  ])
  expect(d.blocks).toEqual(before)
  expect(acceptTex(p, review, new Set())).toBeUndefined()
  const id = before[0].id
  expect(acceptTex(p, review, new Set([id]))).toBe(id)
  expect(d.blocks).toEqual([{ ...before[0], text: review.changes[0].next }, ...before.slice(1)])
  expect(d.versions[0].label).toBe('导入 TeX 修改前')
  expect(d.versions[0].blocks).toEqual(before)
  expect(acceptTex(p, review, new Set([id]))).toBeUndefined()
  undoChange(d, p.messages)
  expect(d.blocks).toEqual(before)
})

it('rejects foreign commands, structural edits, stale exports and concurrent anchor changes', () => {
  const { p, d, src } = scenario()
  for (const text of [
    src.replace('原文', '\\input{a}'),
    src.replace('x^2', '\\write18{x}'),
    src.replace('\\cite[p.~4]', '\\cite[p.~5]'),
    src.replace('章节', '引言'),
    src.replace('20\\%', '25\\%'),
    src.replace('\\label{eq:loss}', '\\label{eq:x}'),
    src.replace(d.blocks[1].id, d.blocks[0].id),
    src.replace('原研究', '非原研究'),
    src.replace('\\date{}', '\\input{a}'),
  ])
    expect(() => reviewTex(p, d, text)).toThrow()
  const modified = src.replace('原文', '变更')
  const review = reviewTex(p, d, modified)
  d.blocks[0].source!.quote = 'updated'
  expect(acceptTex(p, review, new Set([d.blocks[0].id]))).toBeUndefined()
  d.blocks[1].text = '新内容'
  expect(() => reviewTex(p, d, modified)).toThrow(/重新导出/)
  expect(d.versions).toHaveLength(0)
})
