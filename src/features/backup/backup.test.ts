import { describe, it, expect } from 'vitest'
import { createProject, currentProject, emptyWorkspace } from '../../shared/model'
import { recoverNote } from '../notes/recovery'
import { parseWorkspace } from '../workspace/parse'
import { createPaper } from '../workspace/shared'
import { pack, unpack, token } from './archive'
import { copies, decodeManifest, manifest } from './shared'
import { convertLegacy, type Legacy } from './legacy'
import { conversations, historyFor } from '../assistant/shared'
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
  d.texProject={main:'paper.tex',files:[{name:'method.tex',text:'内容'},{name:'refs.bib',text:'@book{a,title={Book}}'}]}
  snapshot(d, p)
  d.tex!.head = d.tex!.head.replace('12pt', '11pt')
  d.texProject.files[0].text='新版'
  for (const project of [
    currentProject(parseWorkspace(JSON.stringify(w))),
    copies(w, decodeManifest(manifest(w))).projects[0],
  ]) {
    const draft = project.drafts.at(-1)!
    expect(asTex(project, draft)).toBe(raw.replace('12pt', '11pt'))
    expect(asTex(project, restoreDraft(draft.versions[0]))).toBe(raw)
    expect(draft.texProject).toEqual(d.texProject)
    expect(restoreDraft(draft.versions[0]).texProject?.files[0].text).toBe('内容')
  }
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
    paper.lineTranslations = [{
      id: 'line',
      source: { paperId: paper.id, page: 2, start: 3, end: 10, quote: 'results' },
      language: '中文',
      text: '研究结果',
      hidden: true,
    }]
    for (const p of original.projects) p.papers.push(paper)
    currentProject(original).notes.push({
      id: 'n',
      text: '摘录',
      modified: 1,
      source: { paperId: paper.id, page: 3, quote: '原文' },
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
