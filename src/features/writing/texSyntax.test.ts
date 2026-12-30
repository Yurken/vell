import { expect, it } from 'vitest'
import { createProject, currentDraft, newBlock } from '../../shared/model'
import { undoChange } from './passage'
import { asTex, sourceView } from './texWriter'
import { editSource, renameSource } from './sourceDocument'
import { makeSnapshot, restoreDraft } from './shared'
import { acceptTex, reviewTex } from './texChanges'
import { safeMath } from './texMath'
import { equationLabels, texParagraph } from './texSyntax'
import { texManuscript } from './importTex'
import { importedDraft } from './importText'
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

it('编辑原生 LaTeX 公式和三线表，导出、编译及外部修订共享文稿结构', async () => {
  const p = createProject('测试')
  const src = [
    '\\title{研究记录}',
    '\\begin{document}',
    '\\maketitle',
    '% \\section{注释}',
    '\\section{摘要}行内 \\(x^2\\) 和 20\\%，见式 \\eqref{eq:a}。',
    '\\begin{equation}\\label{eq:a}',
    'x=\\frac{a}{b}',
    '\\end{equation}',
    '\\[x+y\\]',
    '\\begin{center}',
    '\\begin{tabular}{lr}',
    '\\toprule',
    '方法 & 准确率 \\\\',
    '\\midrule',
    'A \\& B & 20\\% \\\\',
    '\\bottomrule',
    '\\end{tabular}',
    '\\end{center}',
    '\\end{document}',
  ].join('\n')
  const complete = '\\documentclass{article}\n' + src
  const full = importedDraft(texManuscript(complete), '研究记录')
  expect(asTex(p, full)).toBe(complete)
  expect((await compileManuscript(p, full)).latex).toBe(complete)
  const data = texManuscript(src)
  expect(data.title).toBe('研究记录')
  const draft = importedDraft(data, data.title!)
  expect(draft.blocks).toHaveLength(5)
  const before = structuredClone(draft)
  const tex = asTex(p, draft)
  expect(tex).toContain('行内 $x^2$ 和 20\\%，见式 \\eqref{eq:a}。')
  expect(tex).toContain('\\begin{equation}\\label{eq:a}\nx=\\frac{a}{b}\n\\end{equation}')
  expect(tex).toContain('\\[x+y\\]')
  expect(tex).toContain('A \\& B & 20\\% \\\\')
  const compiled = await compileManuscript(p, draft)
  expect(compiled.blocks.map((b) => b.text)).toEqual([
    '摘要',
    '行内 $x^2$ 和 20%，见式 \\eqref{eq:a}。',
    '$$x=\\frac{a}{b}$$ {#eq:a}',
    '$$x+y$$',
    '|方法|准确率|\n|---|---:|\n|A & B|20%|',
  ])
  expect(draft).toEqual(before)
  const changes = reviewTex(p, draft, tex.replace('x=\\frac', 'y=\\frac')).changes
  expect(changes[0].next).toBe(draft.blocks[2].text.replace('x=', 'y='))
  expect(() => reviewTex(p, draft, tex.replace('\\label{eq:a}', '\\label{eq:other}'))).toThrow()
})

it('编辑完整导言区、标题、正文、未写完的命令和注释，导出、编译和恢复保持一致', async () => {
  const p = createProject('实验')
  const d = currentDraft(p)
  const source =
    '% 标题\n\\documentclass[12pt]{article}\n\\usepackage[margin=2cm]{geometry}\n\\title{自定义}\n\\begin{document}\n\\section*{测试}\n正文 \\(a+b\\)\n\n\\textbf{粗体}\n\\end{document}\n% 末尾\n'
  for (const value of [source, source.replace('12pt', '11pt'), source.replace('粗体}', '粗体'), source]) {
    expect(editSource(d, sourceView(p, d), value)).toBe(true)
    expect(asTex(p, d)).toBe(value)
    expect((await compileManuscript(p, d)).latex).toBe(value)
  }
  expect(d.title).toBe('自定义')
  expect(d.blocks[0]).toMatchObject({ text: '测试', section: true })
  const snapshot = makeSnapshot(d, p)
  renameSource(d, '新标题')
  expect(asTex(p, d)).toBe(source.replace('自定义', '新标题'))
  expect(asTex(p, restoreDraft(snapshot))).toBe(source)
})

it('清空模板后逐字输入，能重新识别文档标题、章节和正文并保留原稿', () => {
  const p = createProject('实验')
  const d = currentDraft(p)
  let typed = ''
  editSource(d, sourceView(p, d), typed)
  for (const c of '\\documentclass{article}\n\\title{Manual}\n\\begin{document}\n\\section{A}\nOne\n\nTwo\n\\end{document}') {
    typed += c
    expect(editSource(d, sourceView(p, d), typed)).toBe(true)
    expect(asTex(p, d)).toBe(typed)
  }
  expect(d.title).toBe('Manual')
  expect(d.blocks.map((b) => b.text)).toEqual(['A', 'One', 'Two'])
  expect(d.blocks[0].section).toBe(true)
  const heading = typed.replace('\nOne\n\nTwo', '')
  editSource(d, sourceView(p, d), heading)
  editSource(d, sourceView(p, d), heading.replace('\n\\end', '\nNew paragraph\n\\end'))
  expect(d.blocks.map((b) => b.text)).toEqual(['A', 'New paragraph'])
})

it('修改格式保留证据、段落 ID 和书目，禁止误删关联引用', () => {
  const { p, d } = scenario()
  const id = d.blocks[0].id
  const raw = sourceView(p, d).text
  const changed = raw.replace('UTF8,', 'UTF8,12pt,').replace('原文', '\\textbf{原文}')
  expect(editSource(d, sourceView(p, d), changed)).toBe(true)
  expect(d.blocks[0].id).toBe(id)
  expect(d.blocks[0].source?.page).toBe(4)
  expect(asTex(p, d)).toBe(changed)
  expect(editSource(d, sourceView(p, d), changed.replace('\\cite[p.~4]{Li2022}', ''))).toBe(false)
  expect(asTex(p, d)).toBe(changed)
})

it('自定义稿件以完整源码核对外部改动，保留标题样式并拒绝过期修改', () => {
  const p = createProject('实验')
  const d = currentDraft(p)
  const raw =
    '\\documentclass[11pt]{ctexart}\n\\title{\\bfseries 实验}\n\\begin{document}\n文字\n\\end{document}\n'
  editSource(d, sourceView(p, d), raw)
  expect(d.title).toBe('实验')
  const updated = raw.replace('11pt', '12pt')
  const review = reviewTex(p, d, updated)
  expect(review.full).toBe(true)
  expect(acceptTex(p, review, new Set())).toBeUndefined()
  expect(acceptTex(p, review, new Set([d.id]))).toBeTruthy()
  expect(acceptTex(p, review, new Set([d.id]))).toBeUndefined()
  expect(asTex(p, d)).toBe(updated)
  expect(asTex(p, restoreDraft(d.versions[0]))).toBe(raw)
})

it('TeX 导入忽略外部导言区，不执行外部命令，也不按标记关联项目数据', () => {
  const { p } = scenario()
  const data = texManuscript(
    '\\input{ext}\n\\begin{document}\n% vell:block=other\n\\includegraphics{file}\n\\write18{cmd}\n\\end{document}',
  )
  const d = importedDraft(data, '测试')
  const tex = asTex(p, d)
  expect(tex).not.toMatch(/\\(?:input|includegraphics|write)|vell:block=other/)
  expect(texParagraph(d.blocks[0], new Map()).issue).toContain('按原文保留')
  expect(() => texManuscript('\\begin{document}未结束')).toThrow()
  expect(() => texManuscript('% 注释')).toThrow()
  expect(() => texManuscript('第一段\n\n'.repeat(3001))).toThrow(/3000/)
})

it('供工具读取的源稿不返回本地修订标记、书目标识和选区原句', () => {
  const { p, d } = scenario()
  const tex = asTex(p, d, undefined, true)
  expect(tex).not.toMatch(/vell:|Li2022|private/)
  expect(tex).toContain('\\cite[p.~4]{ref1}')
  expect(tex).toContain('\\bibitem{ref1}')
})
