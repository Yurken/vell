import { describe, it, expect } from 'vitest'
import { createProject, currentProject, emptyWorkspace } from '../../shared/model'
import { recoverNote } from '../notes/recovery'
import { parseStoredWorkspace, parseWorkspace } from '../workspace/parse'
import { createPaper } from '../workspace/shared'
import { matrixRequest } from '../library/matrixRequest'
import { messageEvidence } from '../library/matrixSession'
import { pack, unpack, token } from './archive'
import { copies, decodeManifest, manifest } from './shared'
import { convertLegacy, type Legacy } from './legacy'
import { conversations, historyFor } from '../assistant/shared'
import { memoryRecords, saveMemory } from '../assistant/memories'
import { originState, requestedOrigin } from '../assistant/memoryOrigin'
import { texManuscript } from '../writing/importTex'
import { addManuscript } from '../writing/importText'
import { asTex } from '../writing/texWriter'
import { snapshot, restoreDraft } from '../writing/shared'

it('自定义 LaTeX 导言区、章节格式和版本能从工作区和项目备份中恢复', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const raw =
    '% 保留\n\\documentclass[12pt]{article}\n\\title{\\textbf{Vell}}\n\\begin{document}\n\\section*{Notes}\n\\emph{Text}\n\\end{document}\n'
  addManuscript(p, texManuscript(raw), 'Vell')
  const d = p.drafts.at(-1)!
  d.texProject = {
    main: 'paper.tex',
    files: [
      { name: 'method.tex', text: '内容' },
      { name: 'refs.bib', text: '@book{a,title={Book}}' },
    ],
  }
  snapshot(d, p)
  d.tex!.head = d.tex!.head.replace('12pt', '11pt')
  d.texProject.files[0].text = '新版'
  d.cursor = {
    blockId: d.blocks[0].id,
    offset: 0,
    selectionAt: d.modified ?? 0,
    tex: { name: 'method.tex', offset: 0, end: 2, backward: true },
  }
  p.history = { back: [{ tab: 'write', draftId: d.id, cursor: d.cursor }], forward: [] }
  for (const project of [
    currentProject(parseWorkspace(JSON.stringify(w))),
    copies(w, decodeManifest(manifest(w))).projects[0],
  ]) {
    const draft = project.drafts.at(-1)!
    expect(asTex(project, draft)).toBe(raw.replace('12pt', '11pt'))
    expect(asTex(project, restoreDraft(draft.versions[0]))).toBe(raw)
    expect(draft.texProject).toEqual(d.texProject)
    expect(draft.cursor?.tex).toEqual(d.cursor.tex)
    expect(project.history?.back[0].cursor?.tex).toEqual(d.cursor.tex)
    expect(restoreDraft(draft.versions[0]).texProject?.files[0].text).toBe('内容')
  }
  d.cursor.tex!.offset = -1
  expect(() => decodeManifest(manifest(w))).toThrow()
})

it('项目概览里的研究计划、版本和定位可从工作区和备份恢复', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.plans = [
    {
      id: 'task',
      kind: '任务',
      done: false,
      date: '',
      versions: [
        { text: '复现实验', created: 2, sources: [] },
        { text: '整理数据', created: 1, sources: [] },
      ],
    },
  ]
  p.planId = 'task'
  p.history = { back: [{ tab: 'home', planId: 'task' }], forward: [{ tab: 'notes', returnTo: 'home' }] }
  const local = currentProject(parseWorkspace(JSON.stringify(w)))
  const restored = copies(w, decodeManifest(manifest(w))).projects[0]
  for (const project of [local, restored]) {
    expect(project).toMatchObject({ view: 'home', tabs: ['home'], planId: 'task' })
    expect(project.plans).toEqual(p.plans)
    expect(project.history).toEqual(p.history)
  }
})

it('旧笔记与独立标题、置顶状态可通过工作区、备份及回收站恢复', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const old = { id: 'old', text: '# 正文标题', modified: 1 }
  const titled = { ...old, id: 'new', title: '题'.repeat(200), pinned: true }
  p.notes = [old, { ...old, id: 'blank', title: '', pinned: false }]
  p.deletedNotes = [{ note: titled, position: 1, deleted: 2 }]
  const local = currentProject(parseWorkspace(JSON.stringify(w)))
  const restored = copies(w, decodeManifest(manifest(w))).projects[0]
  for (const project of [local, restored]) {
    expect(project.notes).toStrictEqual(p.notes)
    expect(recoverNote(project, titled.id)).toBe(true)
    expect(project.notes[1]).toEqual(titled)
  }
})

it('工作区和备份校验在用及已删除笔记的标题与置顶字段', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const archive = decodeManifest(manifest(w))
  for (const fields of [{ title: 3 }, { title: '题'.repeat(201) }, { pinned: 'false' }]) {
    const note = { id: 'n', text: '', modified: 1, ...fields }
    for (const notes of [{ notes: [note] }, { deletedNotes: [{ note, position: 0, deleted: 2 }] }]) {
      const projects = [{ ...p, ...notes }]
      expect(() => parseWorkspace(JSON.stringify({ ...w, projects }))).toThrow('项目数据不完整')
      expect(() => decodeManifest(JSON.stringify({ ...archive, projects }))).toThrow('校验失败')
    }
  }
})

it('失败的对比任务在本机和备份中保留重选范围，不把未读原句当成引用', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const paper = createPaper('a'.repeat(64), '来源.pdf', 12)
  p.papers.push(paper)
  const matrixRetry = [{ paperId: paper.id, page: 7, quote: '待核对的选段' }]
  const { prompt, materials } = matrixRequest(matrixRetry)
  p.messages.push({
    id: 'm',
    sessionId: p.sessionId,
    question: prompt,
    answer: '',
    error: '连接中断',
    matrix: true,
    matrixRetry,
    materialLabels: materials.map((item) => item.label),
    excludeFromHistory: true,
  })
  const local = currentProject(parseWorkspace(JSON.stringify(w)))
  const restored = copies(emptyWorkspace(), decodeManifest(manifest(w))).projects[0]
  for (const project of [local, restored]) {
    const message = project.messages[0]
    expect(messageEvidence(message)).toEqual(matrixRetry)
    expect(message.source).toBeUndefined()
    expect(message.materialSources).toBeUndefined()
    expect(historyFor(project)).toEqual([])
  }
  matrixRetry[0].page = -1
  expect(() => decodeManifest(manifest(w))).toThrow()
})

it('opens copies in isolated sessions without forwarding imported conversations or unsent text', () => {
  const source = emptyWorkspace()
  const project = currentProject(source)
  project.assistantDraft = '未发送草稿'
  project.assistantPaused = '暂存问题'
  project.assistantDraftOnly = true
  project.assistantHistory = true
  project.messages.push({ id: 'm', question: '仅本地', answer: '原始内容', sessionId: project.sessionId })
  expect(historyFor(project)).toEqual([])
  const copy = copies(emptyWorkspace(), decodeManifest(manifest(source))).projects[0]
  expect(copy.sessionId).not.toBe(project.sessionId)
  expect(copy.assistantHistory).toBeUndefined()
  expect(copy.assistantDraft).toBeUndefined()
  expect(copy.assistantPaused).toBeUndefined()
  expect(copy.assistantDraftOnly).toBeUndefined()
  expect(conversations(copy.messages)[0][1].map((m) => m.question)).toEqual([
    '仅本地',
    '暂存问题',
    '未发送草稿',
  ])
  expect(copy.messages.slice(1).every((m) => m.unsent && m.error && !m.answer)).toBe(true)
  expect(copy.messages[0].answer).toBe('原始内容')
  expect(copy.messages.every((m) => m.excludeFromHistory)).toBe(true)
  expect(historyFor(copy)).toEqual([])
  copy.messages.push({ id: 'new', sessionId: copy.sessionId, question: '新会话', answer: '继续' })
  expect(historyFor(copy).map((m) => m.content)).toEqual(['新会话', '继续'])
  copy.sessionId = project.sessionId
  expect(historyFor(copy)).toEqual([])
  expect(project.assistantDraftOnly).toBe(true)
  delete project.assistantDraftOnly
  expect(historyFor(project)).toHaveLength(2)
})

it('rejects broken renderer fields before persistence and preserves unknown extensions', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const archive = decodeManifest(manifest(w))
  const decode = (fields: object) =>
    decodeManifest(JSON.stringify({ ...archive, projects: [{ ...p, ...fields }] }))
  for (const fields of [
    { history: {} },
    { assistantPaused: { text: '暂存问题' } },
    { assistantDraftOnly: 'yes' },
    { messages: [{ id: 'm', question: '问题', answer: '', unsent: 2 }] },
    { history: { back: [{}], forward: [] } },
    { history: { back: [], forward: null } },
    { plans: [{ id: 'p', kind: '任务', date: '', done: false, versions: [] }] },
    { plans: [{ id: 'p', kind: '任务', date: '', done: false, versions: [{ created: 0, text: '任务' }] }] },
    { savedSearches: [{ query: 'query', seen: 1 }] },
    { pinned: {} },
    { split: { paperId: 'x' } },
    { promptTemplates: [{ name: '测试' }] },
    { drafts: [{ ...p.drafts[0], frozenRuns: [{}] }] },
    { messages: [{ id: 'm', question: 'q', answer: 'a', tools: 3 }] },
    { drafts: [{ ...p.drafts[0], blocks: [{ id: 'f', text: '图', figure: true }] }] },
  ])
    expect(() => decode(fields)).toThrow('校验失败')
  const future = { extension: { source: 'future', nested: [1, 2, 3] } }
  expect(decode(future).projects[0]).toMatchObject(future)
})

const pdf = '%PDF-1.7\n1 0 obj <<>> endobj\nstartxref\n9\n%%EOF'
const bytes = new TextEncoder().encode(pdf)

describe('project archive', () => {
  it('备份独立的送审 PDF，重复关联的文件仅写一份，拒绝伪造和孤立关联', async () => {
    const w = emptyWorkspace(),
      p = currentProject(w)
    const id = await token(pdf)
    p.drafts[0].blocks[0].text = '冻结正文'
    for (const n of ['1', '2'])
      p.submissions.push({
        id: n,
        venue: '测试',
        deadline: '',
        draftId: p.draftId,
        status: '已投稿',
        comments: [],
        snapshot: { id: n, title: '送审稿', created: 2, blocks: structuredClone(p.drafts[0].blocks) },
        submittedPdf: { origin: 'file', created: 3, id, size: bytes.length },
      })
    const raw = manifest(w)
    const { archive, pdfs } = await unpack(await pack(raw, async () => bytes))
    expect(archive.files).toEqual([{ id, size: bytes.length }])
    expect(pdfs.get(id)).toEqual(bytes)
    expect(archive.projects[0].papers).toHaveLength(0)
    expect(archive.projects[0].submissions).toEqual(p.submissions)
    archive.projects[0].submissions[0].submittedPdf!.size++
    expect(() => decodeManifest(JSON.stringify(archive))).toThrow()
    delete p.submissions[0].snapshot
    expect(() => decodeManifest(manifest(w))).toThrow()
  })
  it('round trips projects and extension fields, writes shared PDFs once, and excludes settings', async () => {
    const original = emptyWorkspace()
    original.settings.baseUrl = 'https://fixture.invalid/private-service'
    original.projects.push(createProject('独立研究'))
    const paper = createPaper(await token(pdf), '测试.pdf', bytes.length)
    paper.lineTranslations = [
      {
        id: 'line',
        source: { paperId: paper.id, page: 2, start: 3, end: 10, quote: 'results' },
        language: '中文',
        text: '研究结果',
        hidden: true,
      },
    ]
    for (const p of original.projects) p.papers.push(paper)
    currentProject(original).notes.push({
      id: 'n',
      text: '摘录',
      modified: 1,
      source: { paperId: paper.id, page: 3, quote: '原文' },
      premises: [{ source: { paperId: paper.id, page: 1, quote: '有限维', start: 1, end: 4 }, scope: '本节' }],
    })
    currentProject(original).history = { back: [{ tab: 'papers', offset: 12 }], forward: [] }
    const raw = manifest(original)
    expect(raw).not.toContain('private-service')
    const blob = await pack(raw, async () => bytes)
    expect(blob.size).toBe(43 + new TextEncoder().encode(raw).length + bytes.length)
    const { archive, pdfs } = await unpack(blob)
    expect(archive.projects).toEqual(original.projects)
    expect(pdfs.get(paper.id)).toEqual(bytes)
    expect(archive.files).toHaveLength(1)
    const restored = copies(original, archive)
    expect(restored.projects[0].id).toBe(restored.active)
    expect(restored.active).not.toBe(original.active)
    expect(restored.projects[0].name).toBe('我的研究（副本）')
    expect(restored.projects[0].notes[0].source?.paperId).toBe(paper.id)
    const claim = restored.projects[0].notes[0]
    expect(claim.premises).toEqual(currentProject(original).notes[0].premises)
    for (const bad of [
      [{ source: claim.source }],
      [{ source: { ...claim.source, paperId: 'a'.repeat(64) } }],
      [{ source: { ...claim.source, page: 2, start: 8 } }],
      [{ source: { ...claim.source, page: 1 }, scope: 3 }],
      [claim.premises![0], claim.premises![0]],
    ]) {
      const invalid = JSON.parse(raw)
      invalid.projects[0].notes[0].premises = bad
      expect(() => decodeManifest(JSON.stringify(invalid))).toThrow()
      expect(() => parseWorkspace(JSON.stringify({ ...original, projects: invalid.projects }))).toThrow()
    }
    expect(restored.projects[0].papers[0].lineTranslations).toEqual(paper.lineTranslations)
    const line = paper.lineTranslations[0]
    for (const bad of [
      [line, line],
      [{ ...line, hidden: 'no' }],
      [{ ...line, source: { ...line.source, paperId: 'a'.repeat(64) } }],
      [{ ...line, source: { ...line.source, end: 2 } }],
    ]) {
      const invalid = JSON.parse(raw)
      invalid.projects[0].papers[0].lineTranslations = bad
      expect(() => decodeManifest(JSON.stringify(invalid))).toThrow()
      expect(() => parseWorkspace(JSON.stringify({ ...original, projects: invalid.projects }))).toThrow()
    }
  })

  it('rejects broken envelopes, missing blobs, forged names, content and duplicate project IDs', async () => {
    const w = emptyWorkspace()
    const p = currentProject(w)
    const id = await token(pdf)
    p.papers.push(createPaper(id, 'test.pdf', bytes.length))
    const raw = manifest(w)
    const blob = await pack(raw, async () => bytes)
    for (const i of [0, 8, 24, 59, blob.size - 1]) {
      const content = new Uint8Array(await blob.arrayBuffer())
      content[i] ^= 1
      await expect(unpack(new Blob([content]))).rejects.toThrow()
    }
    await expect(unpack(blob.slice(0, -1))).rejects.toThrow()
    await expect(unpack(new Blob([blob, '?']))).rejects.toThrow()
    await expect(pack(raw, async () => new Uint8Array(bytes.length))).rejects.toThrow()
    expect(() => decodeManifest(raw.replace(id, '../malformed'))).toThrow()
    const archive = JSON.parse(raw)
    expect(() => decodeManifest(JSON.stringify({ ...archive, files: [] }))).toThrow()
    expect(() => decodeManifest(JSON.stringify({ ...archive, projects: [p, p] }))).toThrow()
    expect(() => decodeManifest(JSON.stringify({ ...archive, projects: [{ ...p, drafts: [] }] }))).toThrow()
  })
})

it('maps old documents, notes, experiments and reviews without fabricating missing anchors', () => {
  const legacy: Legacy = {
    edition: 'com.researchcopilot.desktop',
    bytes: 100,
    token: 'test',
    counts: { experiment_attachments: 3, submissions: 1, writing_drafts: 1 },
    rows: {
      papers: [
        {
          id: 'p',
          title: '研究',
          authors: '["李甲","周乙"]',
          pdfId: 'a'.repeat(64),
          pdfName: 'a.pdf',
          pdfSize: '128',
        },
        { id: 'unlinked', title: '外部论文', issue: 'outside' },
      ],
      paper_notes: [
        { id: 'n', paper_id: 'p', content: '笔记', highlight_positions: '[0.125]', page: '3' },
        { id: 'orphan', paper_id: 'unlinked', content: '保留摘录', page: '2' },
        {
          id: 'rect',
          paper_id: 'p',
          content: '图注',
          page: '4',
          highlight_positions: '[{"x":0.2,"y":0.3,"w":0.2,"h":0.1}]',
        },
      ],
      writing_drafts: [{ id: 'd', project_name: '草稿', main_tex: '正文', bibtex: '书目' }],
      writing_versions: [{ id: 'v', draft_id: 'd', main_tex: '初版' }],
      experiment_records: [{ id: 'r', title: '基线', result: '34' }],
      experiment_snapshots: [{ id: 's', experiment_id: 'r', title: '对照', result_snapshot: '35' }],
      submissions: [{ id: 'sub', title: '手稿', status: 'submitted' }],
      review_comments: [{ id: 'c', submission_id: 'sub', content: '意见', response: '回复', resolved: '1' }],
    },
  }
  const { project, issues } = convertLegacy(legacy)
  expect(project.papers[0].authors).toBe('李甲, 周乙')
  expect(project.candidates?.[0].title).toBe('外部论文')
  expect(project.notes[0].source).toEqual({ paperId: 'a'.repeat(64), quote: '', page: 3 })
  expect(project.notes[0].text).toContain('[0.125]')
  expect(project.notes[1].source).toBeUndefined()
  expect(project.notes[1].text).toContain('第 2 页')
  expect(project.papers[0].annotations?.[0].source).toEqual(project.notes[2].source)
  expect(project.notes[2].source?.rect).toEqual({ x: 0.2, y: 0.3, w: 0.2, h: 0.1 })
  expect(project.drafts[0].versions[0].blocks[0].text).toBe('初版')
  expect(project.drafts[0].blocks[1].text).toBe('书目')
  expect(project.runs.map((r) => r.result)).toEqual(['34', '35'])
  expect(project.submissions[0].comments[0]).toMatchObject({ reply: '回复', resolved: true })
  expect(issues.join(' ')).toContain('3 份实验附件')
  const base = emptyWorkspace()
  expect(() => manifest({ ...base, projects: [project], active: project.id })).not.toThrow()
})

it('原文位置和其他资料分别达到上限时，工作区和备份都能恢复完整阅读记录', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const labels = Array.from({ length: 512 }, (_, i) => '资料' + i)
  p.messages.push({
    id: 'mixed',
    sessionId: p.sessionId,
    question: '检查附录',
    answer: '仅部分查阅',
    materialLabels: labels,
    coverage: { total: 512, pages: [0, 511], partial: [1, 256], order: labels.map((_, i) => 511 - i) },
  })
  const coverage = p.messages[0].coverage!
  for (const restored of [
    currentProject(parseWorkspace(JSON.stringify(w))),
    copies(w, decodeManifest(manifest(w))).projects[0],
  ]) {
    expect(restored.messages[0].coverage).toEqual(coverage)
  }
  for (const invalid of [
    { total: 513, pages: [] },
    { total: 512, pages: [512] },
    { total: 2, pages: [0], partial: [0] },
    { total: 2, pages: [], partial: [2] },
    { total: 2, pages: [], order: [0, 0] },
    { total: 2, pages: [], order: [1] },
    { total: 2, pages: [], order: [0, 512] },
  ]) {
    p.messages[0].coverage = invalid
    expect(() => parseWorkspace(JSON.stringify(w))).toThrow()
    expect(() => decodeManifest(manifest(w))).toThrow()
  }
})

it('手动记忆只恢复已读完的原资料位置和版本，保留已删除或修改的历史引用', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.assistantMemories = [{ id: 'edited', updated: 9, text: '修订后' }]
  const first = { index: 0, id: 'removed', updated: 1 }
  const second = { index: 3, id: 'edited', updated: 2 }
  const coverage = { total: 5, order: [2, 0, 3, 4, 5], pages: [1, 2], partial: [3] }
  const turn = {
    id: 'turn',
    sessionId: p.sessionId,
    question: '核对记录',
    answer: '已核对',
    excludeFromHistory: true,
    materialLabels: ['项目记忆 · 1', '图片', '文献', '项目记忆 · 2', '项目记忆 · 3', '项目记忆 · 4'],
    coverage,
    materialMemoryRefs: [first, second],
  }
  p.messages.push(turn)
  const archived = JSON.parse(manifest(w))
  for (const restored of [
    currentProject(parseStoredWorkspace(JSON.stringify(w))),
    copies(w, decodeManifest(JSON.stringify(archived))).projects[0],
  ]) {
    expect(restored.messages[0]).toEqual(turn)
    expect(historyFor(restored)).toEqual([])
  }
  const badRefs = [
    null,
    [],
    [null],
    [first, { ...second, id: first.id }],
    [first, { ...second, index: first.index }],
    ...[-1, 0.5, 1, 2, 4, 5, 6].map((index) => [{ ...first, index }]),
    ...[' ', 'x'.repeat(257), 1].map((id) => [{ ...first, id }]),
    ...[-1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1'].map((updated) => [{ ...first, updated }]),
    [{ ...first, text: '额外的正文' }],
  ]
  for (const override of [
    { excludeFromHistory: false },
    { excludeFromHistory: undefined },
    { materialLabels: undefined },
    { coverage: undefined },
    { coverage: { ...coverage, order: undefined } },
    ...badRefs.map((materialMemoryRefs) => ({ materialMemoryRefs })),
  ]) {
    const invalid = Object.assign({}, turn, override)
    p.messages[0] = invalid
    archived.projects[0].messages[0] = invalid
    expect(() => parseStoredWorkspace(JSON.stringify(w)), JSON.stringify(override)).toThrow()
    expect(() => decodeManifest(JSON.stringify(archived)), JSON.stringify(override)).toThrow()
  }
})

it('手动记忆的已读引用遵循每轮最多 256 条文本资料的限制', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const pages = Array.from({ length: 257 }, (_, i) => i)
  const refs = pages.map((index) => ({ index, id: 'memory-' + index, updated: 1 }))
  p.messages.push({
    id: 'turn',
    sessionId: p.sessionId,
    question: '核对',
    answer: '已读',
    excludeFromHistory: true,
    materialLabels: pages.map((i) => '资料' + i),
    coverage: { total: 257, order: pages, pages },
    materialMemoryRefs: refs.slice(1),
  })
  expect(() => manifest(w)).not.toThrow()
  p.messages[0].materialMemoryRefs = refs
  expect(() => parseStoredWorkspace(JSON.stringify(w))).toThrow()
  expect(() => manifest(w)).toThrow()
})

it('带出处的记忆可从项目备份和文件重建，拒绝异常记录，恢复副本独立判断出处变化', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.notes.push({ id: 'n', modified: 1, text: '原文' })
  p.runs.push({ id: 'r', name: '实验', created: 2, config: '参数', result: 'A=1', log: '' })
  saveMemory(p, { noteId: 'n', recall: 'always', text: '结论', sourceQuote: '原文' })
  saveMemory(p, { runId: 'r', recall: 'always', text: '实验结论', sourceQuote: 'A=1' })
  const copy = copies(w, decodeManifest(manifest(w))).projects[0]
  expect(copy.id).not.toBe(p.id)
  expect(copy.assistantMemories).toEqual(p.assistantMemories)
  const restored = memoryRecords(copy, '提问')
  expect(restored).toHaveLength(2)
  expect(restored.find((row) => row.text === '结论')).toMatchObject({ sourceRange: { field: 'text', start: 0, end: 2 } })
  expect(restored.find((row) => row.text === '实验结论')).toMatchObject({ sourceRange: { field: 'result', start: 0, end: 3 } })
  copy.notes[0].text = '已修改'
  copy.runs = []
  expect(memoryRecords(copy, '提问')).toEqual([])
  expect(memoryRecords(currentProject(parseWorkspace(JSON.stringify(w))), '提问')).toHaveLength(2)
  const m = p.assistantMemories![0]
  const valid = m.origin!
  for (const invalid of [
    { kind: 'file' }, { id: '' }, { version: 'bad' },
    ...[{ start: -1 }, { end: 0 }, { end: 0.5 }, { end: 801 }, { field: 'result' }].map((field) =>
      ({ range: { ...valid.range, ...field } })),
  ]) {
    m.origin = Object.assign({}, valid, invalid)
    expect(() => parseWorkspace(JSON.stringify(w))).toThrow()
    expect(() => decodeManifest(manifest(w))).toThrow()
  }
})

it('记忆的多份出处可从备份和工作区恢复，拒绝孤立、重复、越界和异常附加记录', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.notes.push({ id: 'n', modified: 1, text: '原文' })
  p.runs.push({ id: 'r', name: '实验', created: 2, config: '参数', result: 'A=1', log: '' })
  const sources = [
    { noteId: 'n', sourceQuote: '原文' },
    { runId: 'r', sourceQuote: 'A=1' },
  ]
  saveMemory(p, { text: '结论', recall: 'always', sources })
  const m = p.assistantMemories![0]
  for (const copy of [
    copies(w, decodeManifest(manifest(w))).projects[0],
    currentProject(parseWorkspace(JSON.stringify(w))),
  ]) {
    expect(copy.assistantMemories).toEqual([m])
    expect(memoryRecords(copy, '继续')[0].sources).toMatchObject([
      { noteId: 'n', sourceRange: { field: 'text' } },
      { runId: 'r', sourceRange: { field: 'result' } },
    ])
    copy.runs[0].result = 'A=2'
    expect(memoryRecords(copy, '继续')).toEqual([])
    expect(memoryRecords(p, '继续')).toHaveLength(1)
  }
  const other = m.additionalOrigins![0]
  for (const invalid of [
    { origin: undefined },
    { additionalOrigins: [] },
    { additionalOrigins: [m.origin] },
    { additionalOrigins: [{ ...other, version: 'bad' }] },
    { additionalOrigins: [{ ...other, range: { ...other.range, field: 'text' } }] },
    { additionalOrigins: Array.from({ length: 8 }, (_, i) => ({ ...other, id: String(i) })) },
  ]) {
    p.assistantMemories = [Object.assign({}, m, invalid)]
    expect(() => parseWorkspace(JSON.stringify(w))).toThrow()
    expect(() => decodeManifest(manifest(w))).toThrow()
  }
})

it('项目文件与完整备份保留各出处的选段定位信息，记忆中不复制原句', async () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const noteQuote = '🌱\r\n复测值'
  const result = '实测 MRR=0.347'
  p.notes.push({ id: 'n', text: '说明\r\n' + noteQuote, modified: 1 })
  p.runs.push({ id: 'r', name: '实验', created: 2, config: '', result, log: '' })
  const sources = [
    { noteId: 'n', sourceQuote: noteQuote.replace('\r\n', '\n') },
    { runId: 'r', sourceQuote: result },
  ]
  const receipt = saveMemory(p, { text: '复测结论', recall: 'always', sources })
  const entry = p.assistantMemories![0]
  expect(entry.origin?.range).toEqual({ field: 'text', start: 4, end: 11 })
  expect(entry.origin?.quoteKey).toMatch(/^0006[0-9a-f]{24}$/)
  expect(entry.additionalOrigins![0].quoteKey).toMatch(/^000c[0-9a-f]{24}$/)
  expect(JSON.stringify(entry)).not.toContain('复测值')
  expect(JSON.stringify(entry)).not.toContain(result)
  expect(JSON.stringify(receipt)).not.toContain('quoteKey')
  const { archive } = await unpack(await pack(manifest(w), async () => new Uint8Array()))
  for (const copy of [
    currentProject(parseStoredWorkspace(JSON.stringify(w))),
    copies(w, archive).projects[0],
  ]) {
    expect(copy.assistantMemories).toEqual([entry])
    expect(memoryRecords(copy, '继续')).toHaveLength(1)
    copy.notes[0].text = '插入一行\n' + copy.notes[0].text.replaceAll('\r\n', '\n')
    copy.runs[0].result = '新增\n' + result
    expect(memoryRecords(copy, '继续')).toEqual([])
    expect(JSON.stringify(memoryRecords(copy))).not.toContain('reviewRange')
    const pending = memoryRecords(copy, undefined, undefined, true)
    expect(pending[0].sources).toMatchObject([
      { sourceStatus: 'changed', reviewRange: { field: 'text', start: 8, end: 14 } },
      { sourceStatus: 'changed', reviewRange: { field: 'result', start: 3, end: 15 } },
    ])
    expect(JSON.stringify(pending)).not.toContain('quoteKey')
    expect(JSON.stringify(pending)).not.toContain('复测值')
    expect(JSON.stringify(pending)).not.toContain(result)
  }
})

it('同句分属笔记正文和 PDF 引文时，恢复完整备份后仍使用原来的页内锚点', async () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const paperId = await token(pdf)
  const quote = '实验设置。按时间先后划分。'
  const source = { paperId, page: 7, quote, start: 100, end: 100 + quote.length }
  p.papers.push(createPaper(paperId, '论文.pdf', bytes.length))
  p.notes.push({ id: 'note', text: quote, modified: 1, source })
  const args = { noteId: 'note', sourceQuote: '按时间先后划分' }
  expect(() => requestedOrigin(p, args)).toThrow(/sourceField/)
  expect(() => requestedOrigin(p, { noteId: 'note', sourceField: 'pdf' })).toThrow(/选段原文/)
  saveMemory(p, { ...args, text: '论文评估方案', sourceField: 'pdf' })
  saveMemory(p, { ...args, text: '个人记录', sourceField: 'text' })
  const { archive } = await unpack(await pack(manifest(w), async () => bytes))
  for (const copy of [currentProject(parseStoredWorkspace(JSON.stringify(w))), copies(w, archive).projects[0]]) {
    const [paper, note] = memoryRecords(copy)
    expect(paper).toMatchObject({ paperId, page: 7, sourceRange: { field: 'pdf', start: 5 } })
    expect(note.sourceRange?.field).toBe('text')
    expect(note).not.toHaveProperty('paperId')
    expect(originState(copy, copy.assistantMemories![0].origin!).pdf).toEqual(source)
    expect(JSON.stringify(copy.assistantMemories)).not.toContain(args.sourceQuote)
    copy.notes[0].source!.start = 200
    expect(originState(copy, copy.assistantMemories![0].origin!).pdf).toBeUndefined()
  }
})

it('工作区和备份拒绝畸形或脱离选段的定位信息，定位值不符时暂停使用', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.notes.push({ id: 'n', text: '原文', modified: 1 })
  p.runs.push({ id: 'r', name: '实验', created: 2, config: '', result: 'A=1', log: '' })
  const sources = [{ noteId: 'n', sourceQuote: '原文' }, { runId: 'r', sourceQuote: 'A=1' }]
  saveMemory(p, { text: '复测结论', recall: 'always', sources })
  const entry = p.assistantMemories![0]
  const key = '0002' + 'a'.repeat(24)
  const bad = [
    null, 1, '', key.slice(1), key + '0', key.toUpperCase(), '0000' + 'b'.repeat(24), '0004' + 'a'.repeat(24),
  ]
  for (const origin of [entry.origin!, entry.additionalOrigins![0]]) {
    const original = { ...origin }
    for (const invalid of [{ quoteKey: key, range: undefined }, ...bad.map((quoteKey) => ({ quoteKey }))]) {
      Object.assign(origin, original, invalid)
      expect(() => parseStoredWorkspace(JSON.stringify(w)), JSON.stringify(invalid)).toThrow()
      expect(() => decodeManifest(manifest(w)), JSON.stringify(invalid)).toThrow()
    }
    Object.assign(origin, original)
    origin.quoteKey = original.quoteKey!.slice(0, 4) + '0'.repeat(24)
    for (const copy of [
      currentProject(parseStoredWorkspace(JSON.stringify(w))),
      copies(w, decodeManifest(manifest(w))).projects[0],
    ]) {
      expect(memoryRecords(copy, '继续')).toEqual([])
      expect(memoryRecords(copy, undefined, undefined, true)[0].sourceStatus).toBe('changed')
    }
    delete origin.quoteKey
    expect(() => parseStoredWorkspace(JSON.stringify(w))).not.toThrow()
    expect(() => decodeManifest(manifest(w))).not.toThrow()
    Object.assign(origin, original)
  }
})

it('限定短语随项目文件和完整备份恢复，正文单独命中不会自动使用', async () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.notes.push({ id: 'n', text: '实测配置', modified: 1 })
  const triggers = ['批量大小', 'batch size']
  const text = '受显存限制，每批至多 16 个样本。'
  saveMemory(p, { text, recall: 'relevant', triggers, noteId: 'n', sourceQuote: '实测配置' })
  const { archive } = await unpack(await pack(manifest(w), async () => new Uint8Array()))
  for (const copy of [
    currentProject(parseStoredWorkspace(JSON.stringify(w))),
    copies(w, archive).projects[0],
  ]) {
    expect(copy.assistantMemories?.[0].triggers).toEqual(triggers)
    expect(memoryRecords(copy, '显存限制')).toEqual([])
    for (const question of triggers) expect(memoryRecords(copy, question).map((m) => m.text)).toEqual([text])
    copy.notes[0].text = '配置已变更'
    expect(memoryRecords(copy, triggers[0])).toEqual([])
  }
})

it('工作区和备份拒绝无效限定短语，避免误按正文或始终使用', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const memory = { id: 'm', updated: 1, text: '结论', recall: 'relevant' as const, triggers: ['批量大小'] }
  p.assistantMemories = [memory]
  const archived = JSON.parse(manifest(w))
  const invalidTriggers = [
    null,
    [],
    '批量大小',
    [3],
    [''],
    ['空'],
    [' 组会'],
    ['组会\n时间'],
    ['组会\u200b时间'],
    ['密码=示例'],
    ['批量大小', '批量大小'],
    ['ＢＡＴＣＨ  SIZE', 'batch size'],
    ['长'.repeat(81)],
    Array.from({ length: 9 }, (_, i) => '标题' + i),
  ]
  for (const invalid of [
    { recall: undefined },
    { recall: 'always' },
    ...invalidTriggers.map((triggers) => ({ triggers })),
  ]) {
    const value = Object.assign({}, memory, invalid)
    p.assistantMemories = [value]
    archived.projects[0].assistantMemories = [value]
    expect(() => parseStoredWorkspace(JSON.stringify(w)), JSON.stringify(value)).toThrow()
    expect(() => decodeManifest(JSON.stringify(archived)), JSON.stringify(value)).toThrow()
  }
})

it('项目长期记忆的使用方式与本轮引用可随项目恢复，未知授权方式拒绝载入', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.assistantMemories = [
    { id: 'm', updated: 1, text: '手工' },
    { id: 'a', updated: 2, text: '中文优先', recall: 'always' },
    { id: 'r', updated: 3, text: '引文格式', recall: 'relevant', scope: 'write' },
  ]
  p.messages.push({
    id: 't',
    sessionId: p.sessionId,
    question: '示例',
    answer: '回答',
    memoryRefs: [{ id: 'a', updated: 2 }],
    skippedMemories: 1,
    conflictingMemories: 2,
    excludeFromHistory: true,
  })
  const saved = manifest(w)
  for (const other of [
    currentProject(parseWorkspace(JSON.stringify(w))),
    copies(w, decodeManifest(saved)).projects[0],
  ]) {
    expect(other.assistantMemories).toEqual(p.assistantMemories)
    expect(other.messages.at(-1)?.memoryRefs).toEqual([{ id: 'a', updated: 2 }])
    expect(other.messages.at(-1)?.skippedMemories).toBe(1)
    expect(other.messages.at(-1)?.conflictingMemories).toBe(2)
  }
  p.assistantMemories[2].paused = true
  const snapshot = decodeManifest(manifest(w))
  expect(currentProject(parseWorkspace(JSON.stringify(w))).assistantMemories).toEqual(p.assistantMemories)
  const copy = copies(w, snapshot).projects[0]
  expect(copy.sessionId).not.toBe(p.sessionId)
  expect(copy.assistantMemories).toEqual(decodeManifest(saved).projects[0].assistantMemories)
  expect(snapshot.projects[0].assistantMemories?.[2].paused).toBe(true)
  Object.assign(p.assistantMemories[2], { paused: 'true' })
  expect(() => parseWorkspace(JSON.stringify(w))).toThrow()
  expect(() => decodeManifest(manifest(w))).toThrow()
  delete p.assistantMemories[2].paused
  Object.assign(p.assistantMemories[2], { scope: 'pdf:private-file' })
  expect(() => parseWorkspace(JSON.stringify(w))).toThrow()
  expect(() => decodeManifest(manifest(w))).toThrow()
  p.assistantMemories[2].scope = 'pdf'
  Object.assign(p.assistantMemories[1], { recall: 'invalid' })
  expect(() => parseWorkspace(JSON.stringify(w))).toThrow()
  expect(() => decodeManifest(manifest(w))).toThrow()
})
