import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import {
  blockSources,
  citedPages,
  createProject,
  currentDraft,
  newDraft,
  type Project,
  type Source,
} from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { removePaper } from '../library/removal'
import { previewRows } from './BatchPreview'
import { DraftHistory } from './history'
import { InsertDialog } from './InsertDialog'
import { insertEvidence, prepareInsert, previewFigure } from './insertSources'
import { applyInsert, asMarkdown, makeSnapshot, readyForDraft, references, undo, type Insert } from './shared'

function fixture() {
  const p = createProject('研究')
  const d = currentDraft(p)
  p.papers = [createPaper('a', '研究甲.pdf', 100), createPaper('b', '研究乙.pdf', 200)]
  const first: Source = { paperId: 'a', page: 2, start: 5, end: 9, quote: '原文甲一' }
  const second = { ...first, start: 20, end: 24, quote: '原文甲二' }
  const other = { paperId: 'b', page: 7, quote: '原文乙' }
  const web = {
    id: 'w',
    title: '数据来源',
    authors: '作者',
    year: '2026',
    doi: '',
    url: 'https://example.org',
    accessed: '2026-03-01',
    quote: '网页原始记录',
  }
  const item = {
    text: '初步观察',
    source: first,
    extraSources: [second, structuredClone(first), other, second],
    web,
  }
  return { p, d, first, second, other, web, item, after: d.blocks[0].id }
}

function preview(p: Project, item: Insert) {
  return renderToStaticMarkup(
    <InsertDialog onCited={() => {}} project={p} insert={item} apply={() => {}} edit={() => {}} onClose={() => {}} />,
  )
}

it('单条和批量预览逐项显示多处 PDF 和网页，重复锚点只出现一次', () => {
  const { p, item } = fixture()
  const batch = { text: '', items: [item, { text: '另段' }] }
  for (const html of [preview(p, item), preview(p, batch)]) {
    for (const quote of ['原文甲一', '原文甲二', '原文乙', '网页原始记录'])
      expect(html.split(quote)).toHaveLength(2)
    expect(html).toContain('第 7 页')
  }
  expect(preview(p, item)).toContain('插入段落与引用')
  expect(preview(p, item)).not.toContain('引用到已有段落')
  expect(preview(p, batch)).toContain('查看出处 · 4')
})

it('同页不同选区保留独立回查，网页与 PDF 同时写入、存档，引用按页去重', () => {
  const { p, d, item, web, first, second, other, after } = fixture()
  const shown = structuredClone(insertEvidence(p, item))
  expect(shown.sources).toEqual([first, second, other])
  expect(applyInsert(p, item, after)).toBe(true)
  const b = d.blocks[0]
  expect(b.source).toBeUndefined()
  expect(b.web).toEqual(web)
  expect(citedPages(b)).toEqual([first, other])
  const snapshot = makeSnapshot(d, p)
  first.quote = '改动原文甲'
  web.title = '修改网页标题'
  second.start = 100
  expect(blockSources(b)).toEqual(shown.sources)
  expect(b.web).toEqual(shown.web)
  expect(blockSources(snapshot.blocks[0])).toEqual(shown.sources)
  expect(references(p, d).map((r) => r.id)).toEqual(['w', 'a', 'b'])
  const output = asMarkdown(p, d)
  expect(output).toContain('数据来源')
  expect(output.match(/研究甲，第 2 页/g)).toHaveLength(1)
  expect(output).toContain('研究乙，第 7 页')
  expect(output).not.toMatch(/原文|网页原始记录/)
  undo(d)
  expect(d.blocks[0].id).toBe(after)
  expect(blockSources(d.blocks[0])).toEqual([])
})

it('整批改序后仅保留各自勾选的出处，切换稿件、撤销和重做保持独立', () => {
  const { p, item, first, other } = fixture()
  const target = newDraft('报告')
  p.drafts.push(target)
  const before = structuredClone(p)
  const rows = previewRows([
    item,
    { text: '无来源' },
    { text: '计划片段', extraSources: [other, other, first] },
  ])!
  const items = [rows[2], rows[0], rows[1]]
  expect(applyInsert(p, { draftId: target.id, text: '', items }, target.blocks[0].id)).toBe(true)
  const saved = structuredClone(target.blocks)
  expect(saved[0].source).toBeUndefined()
  expect(blockSources(saved[0])).toEqual([other, first])
  expect(saved[0].web).toBeUndefined()
  expect(saved[1].web).toEqual(item.web)
  expect(blockSources(saved[1])).toEqual(insertEvidence(p, item).sources)
  expect(blockSources(saved[2])).toEqual([])
  expect(saved[2].web).toBeUndefined()
  expect(p.drafts[0]).toEqual(before.drafts[0])
  const history = new DraftHistory()
  history.track(before, p, before.drafts[1], target)
  const replay = structuredClone(p)
  expect(history.travel(replay, 'undo')).toBeDefined()
  expect(currentDraft(replay).blocks).toEqual(before.drafts[1].blocks)
  expect(history.travel(replay, 'redo')).toBeDefined()
  expect(currentDraft(replay).blocks).toEqual(saved)
})

it('预览后移除次要文献，所有写入路径再次核对并整批拒绝，移出问题行后可继续', () => {
  const { p, d, item, first, after } = fixture()
  const intact = { text: '可用段落', source: first }
  const batch = { text: '', items: [intact, item] }
  d.blocks[0].text = '现有正文'
  expect(readyForDraft(p, batch.items)).toBe(true)
  expect(removePaper(p, 'b')).toBe(true)
  const before = structuredClone(p)
  expect(readyForDraft(p, batch.items)).toBe(false)
  for (const input of [item, batch]) {
    const html = preview(p, input)
    expect(html).toContain('文献已移除')
    expect(html).toMatch(/<button[^>]*primary[^>]*disabled/)
    expect(applyInsert(p, input, after)).toBe(false)
  }
  expect(applyInsert(p, { ...item, web: undefined, attachTo: structuredClone(d.blocks[0]) }, after)).toBe(
    false,
  )
  expect(p).toEqual(before)
  expect(applyInsert(p, { text: '', items: [intact] }, after)).toBe(true)
  expect(d.blocks).toHaveLength(2)
})

it('补到已有正文仅增加未关联的原文，原本的网页、插图和段落内容不变', () => {
  const { p, d, item, first, second, other, after } = fixture()
  const root = d.blocks[0]
  root.text = '原正文'
  const figure = { ...first, quote: '', rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.4 } }
  root.source = figure
  root.figure = true
  root.extraSources = [first]
  const before = structuredClone(root)
  expect(applyInsert(p, { ...item, attachTo: before }, after)).toBe(false)
  const append = { ...item, web: undefined, attachTo: before }
  expect(applyInsert(p, append, after)).toBe(true)
  expect(root).toEqual({ ...before, extraSources: [first, second, other] })
  expect(d.lastRewrite).toEqual({ before, after: root })
  expect(applyInsert(p, { ...append, attachTo: structuredClone(root) }, after)).toBe(false)
})

it('只给原有的单一框选默认附图，不把其他引用或文本区域当作新图片', () => {
  const { first, other, web } = fixture()
  const source = { ...first, rect: { x: 0.1, y: 0.2, w: 0.2, h: 0.4 }, quote: '' }
  const item = { source, text: '图题' }
  expect(previewFigure(item)).toBe(true)
  expect(previewFigure({ ...item, source: { ...source, textRegion: true } })).toBe(false)
  const rows = previewRows([
    item,
    { ...item, web },
    { ...item, extraSources: [other] },
    { text: '计划', extraSources: [source] },
  ])!
  expect(rows.map((r) => r.figure)).toEqual([true, false, false, false])
  const { p, d, after } = fixture()
  expect(applyInsert(p, { text: '', items: rows }, after)).toBe(true)
  expect(d.blocks.map((b) => b.figure)).toEqual([true, false, false, false])
  expect(d.blocks[2].source).toEqual(source)
  expect(d.blocks[2].extraSources).toEqual([other])
})

it('独立处理回答选材、实验图片和网页笔记，禁止额外锚点进入未确认的路径', () => {
  const { p, after, item, other, web } = fixture()
  const note = { ...newNote('网页笔记'), web }
  p.notes = [note]
  expect(insertEvidence(p, { text: '内容', noteId: note.id }).web).toEqual(web)
  expect(insertEvidence(p, { text: '内容', noteId: note.id, extraSources: [other] }).web).toBeUndefined()
  const image = { id: 'img', size: 12, name: '结果.png', kind: 'png' as const }
  const run = {
    id: 'run',
    name: '实验',
    created: 1,
    result: '结果',
    log: '',
    config: '',
    attachments: [image],
  }
  p.runs = [run]
  p.messages = [{ id: 'm', question: '问题', answer: '回答' }]
  const answerEvidence = { projectId: p.id, messageId: 'm', sources: [], runs: [] }
  const inputs: Insert[] = [
    { text: '不合法的额外来源', extraSources: [{ ...other, page: 0 }] },
    { text: '批量的额外来源', extraSources: [other], items: [item] },
    { text: '插图', run, image, extraSources: [other] },
    { text: '回答', answerEvidence, extraSources: [other] },
    { ...item, web: { ...web, id: other.paperId } },
  ]
  const before = structuredClone(p)
  for (const input of inputs) expect(applyInsert(p, input, after)).toBe(false)
  expect(p).toEqual(before)
})

it('批量预览区分同名实验，项目内序号和种子不写入正文、不改变原材料', () => {
  const { p, d, after } = fixture()
  p.runs = ['r1', 'r2'].map((id, i) => ({
    id,
    name: '同名实验',
    seed: String(30 + i),
    result: '结果',
    config: '',
    log: '',
    created: i,
  }))
  const item = {
    text: '',
    items: p.runs.map((r) => ({ label: '实验 · 同名实验', text: r.result, runId: r.id })).reverse(),
  }
  const before = structuredClone(item)
  const html = preview(p, item)
  expect(html).toContain('1 · 实验 · 同名实验 · 第 2 次 · 种子 31')
  expect(html).toContain('2 · 实验 · 同名实验 · 第 1 次 · 种子 30')
  expect(applyInsert(p, item, after)).toBe(true)
  expect(item).toEqual(before)
  expect(d.blocks.map((b) => [b.runId, b.text])).toEqual([
    ['r2', '结果'],
    ['r1', '结果'],
  ])
  expect(JSON.stringify(d)).not.toMatch(/同名实验|种子/)
})

it('确认前重读笔记正文和出处，文件修改时间相同也拦截，预览文字可自由改写', () => {
  const { p, d, after, first, second } = fixture()
  const note = newNote('验证集按时间切分。', first)
  p.notes = [note]
  d.blocks[0].text = '原段落'
  const input = prepareInsert(p, { text: note.text, noteId: note.id, source: first })
  input.text = '用户改写后的段落'
  const before = structuredClone(d)
  const original = structuredClone(note)
  for (const change of [{ text: '改按来源切分' }, { source: second }, { title: '另一份记录' }]) {
    p.notes[0] = { ...original, ...change }
    expect(p.notes[0].modified).toBe(original.modified)
    const html = preview(p, input)
    expect(html).toContain('关联笔记已变化')
    expect(html).toMatch(/<button[^>]*primary[^>]*disabled/)
    expect(applyInsert(p, input, after)).toBe(false)
    expect(applyInsert(p, { ...input, attachTo: before.blocks[0] }, after)).toBe(false)
    expect(d).toEqual(before)
  }
  p.notes[0] = { ...original, modified: original.modified + 1, pinned: true }
  expect(applyInsert(p, input, after)).toBe(true)
  expect(d.blocks.at(-1)).toMatchObject({ noteId: note.id, noteAt: p.notes[0].modified, text: input.text })
  expect(JSON.stringify(d)).not.toMatch(/noteVersion|验证集按时间/)
})

it('LaTeX 子文件光标引用也会在笔记原文变更后停用', () => {
  const { p, d, after, first } = fixture()
  const note = newNote('旧笔记', first)
  p.notes = [note]
  p.papers[0].doi = '10.1234/test'
  d.blocks[0].text = '\\input{chapter}\n\\bibliography{refs}'
  d.texProject = {
    main: 'main.tex',
    files: [
      { name: 'chapter.tex', text: '研究' },
      { name: 'refs.bib', text: '@book{ref,title={研究甲},doi={10.1234/test}}' },
    ],
  }
  d.cursor = { blockId: after, offset: 0, tex: { name: 'chapter.tex', offset: 2 } }
  const input = prepareInsert(p, { text: note.text, noteId: note.id, source: first })
  const valid = preview(p, input)
  expect(valid).toContain('引用预览')
  expect(valid).not.toMatch(/<button[^>]*primary[^>]*disabled/)
  note.text = '已撤回旧结论'
  const stale = preview(p, input)
  expect(stale).toContain('关联笔记已变化')
  expect(stale).toMatch(/<button[^>]*primary[^>]*disabled/)
})

it('实验新段落与补引都核对实测、条件和目标文稿保留的版本', () => {
  const { p, d, after, first } = fixture()
  const run = { id: 'r', name: 'R28', created: 1, result: 'MRR=0.347', config: 'k=8', log: '' }
  p.runs = [run]
  const old = newDraft('历史稿件')
  old.frozenRuns = [{ id: run.id, name: run.name, result: 'MRR=0.142' }]
  p.drafts.push(old)
  const input = prepareInsert(p, { text: run.result, run })
  const batch = prepareInsert(p, { text: '', items: [{ text: run.result, runId: run.id }] })
  for (const change of [
    { result: 'MRR=0.811' },
    { status: '失败' as const },
    { config: 'k=16' },
    { source: first },
  ]) {
    p.runs[0] = { ...run, ...change }
    for (const item of [input, batch]) {
      expect(preview(p, item)).toContain('实验记录已变化')
      expect(applyInsert(p, item, after)).toBe(false)
    }
    expect(applyInsert(p, { text: run.result, run }, after)).toBe(false)
  }
  p.runs[0] = { ...run, log: '本地调试日志' }
  const before = structuredClone(p)
  for (const item of [input, batch]) {
    const pinned = { ...item, draftId: old.id }
    expect(preview(p, pinned)).toContain('文稿保留了不同的实验版本')
    expect(applyInsert(p, pinned, old.blocks[0].id)).toBe(false)
  }
  expect(p).toEqual(before)
  expect(applyInsert(p, { ...input, text: '核对完成。' }, after)).toBe(true)
  expect(d.blocks[0]).toMatchObject({ runId: run.id, text: '核对完成。' })
  expect(JSON.stringify(d)).not.toMatch(/runVersion|调试日志|k=8/)
})

it('混选笔记和实验后改序，单条有变化则整批不写入，移除问题行仍可提交其余内容', () => {
  const { p, d, after, web } = fixture()
  const note = { ...newNote('笔记原文'), web }
  const run = { id: 'r', name: 'R28', created: 1, result: 'MRR=0.347', config: 'k=8', log: '' }
  p.notes = [note]
  p.runs = [run]
  const batch = prepareInsert(p, {
    text: '',
    items: [
      { text: note.text, noteId: note.id },
      { text: run.result, runId: run.id },
    ],
  })
  const [n, r] = previewRows(batch.items)!
  batch.items = [{ ...r, text: '我已核对结果。' }, n]
  note.web.quote = '新网页原文'
  const before = structuredClone(p)
  expect(readyForDraft(p, batch.items)).toBe(false)
  const html = preview(p, batch)
  expect(html).toContain('关联笔记已变化')
  expect(html).toContain('网页原始记录')
  expect(html).not.toContain('新网页原文')
  expect(applyInsert(p, batch, after)).toBe(false)
  expect(p).toEqual(before)
  batch.items.pop()
  expect(applyInsert(p, batch, after)).toBe(true)
  expect(d.blocks).toHaveLength(1)
  expect(d.blocks[0]).toMatchObject({ runId: run.id, text: '我已核对结果。' })
})
