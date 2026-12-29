import { expect, it } from 'vitest'
import { createProject, currentDraft, newDraft, type Run } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { decodeManifest, manifest } from '../backup/shared'
import { asBib } from './texWriter'
import { copyScope, manuscriptCopy } from './manuscriptCopy'

function fixture() {
  const p = createProject('私有项目')
  const a = createPaper('a'.repeat(64), '私有文件.pdf', 125)
  a.title = '本地更新题名'
  a.tags = '私有标签'
  a.method = '私有矩阵'
  const b = createPaper('b'.repeat(64), '私有二.pdf', 12)
  b.title = '已归档文献'
  const c = createPaper('c'.repeat(64), '私有文献三.pdf', 50)
  p.papers = [a, c]
  p.removedPapers = [{ paper: b, removed: Date.now(), topicIds: [] }]
  p.notes.push(newNote('私有笔记'))
  p.assistantDraft = '私有草稿'
  const run: Run = {
    id: '私有实验号',
    name: '实测一',
    result: '新数据',
    config: '私有参数',
    log: '私有日志',
    created: 1,
  }
  const fail: Run = { ...run, id: 'fail', name: '失败试验', status: '失败', result: '私有中断前输出' }
  p.runs = [run, fail, { ...run, id: 'unrelated', result: '私有无关实验' }]
  const d = currentDraft(p)
  d.title = '观测报告'
  p.drafts.push(newDraft('私有别稿'))
  d.memo = '私有便签'
  d.versions = [{ title: d.title, id: 'v', created: 1, blocks: [{ id: 'old', text: '私有历史' }] }]
  d.frozenPapers = [
    { id: a.id, title: '引用时题名', authors: '作者', year: '2023', doi: 'doi', bibKey: 'stableKey' },
  ]
  d.frozenRuns = [
    {
      id: run.id,
      name: '实测一',
      result: '得分 64',
      source: { paperId: c.id, page: 1, quote: '私有实验摘录' },
    },
  ]
  const source = {
    paperId: a.id,
    page: 7,
    quote: '私有引文',
    start: 1,
    end: 10,
    rect: { x: 0, y: 0, w: 0.5, h: 0.2, extra: '私有选区备注' },
  }
  const web = {
    id: '私有标识',
    url: 'https://openreview.net/forum?id=Test&token=private#payload',
    title: '网页依据',
    quote: '私有网页摘录',
    doi: '',
    authors: '甲',
    year: '2024',
    accessed: '2026-01-01',
  }
  d.blocks = [
    { id: '私有段落', text: '结果', section: true },
    {
      id: 'first',
      text: '保留正文',
      source,
      extraSources: [{ paperId: b.id, page: 3, quote: '私有摘录' }],
      noteId: p.notes[0].id,
      surveyText: '私有综述',
      runId: run.id,
      runIds: [fail.id],
    },
    { id: 'second', text: '网页出处', web, runIds: [run.id] },
  ]
  return { p, d, a, b, c, run, scope: copyScope(p, d) }
}
const noSelection = { pdfs: new Set<string>(), runs: new Set<string>() }
it('默认只携当前稿与冻结书目、页码及矩形，网页去掉参数，不复制引用摘录和编辑历史', () => {
  const { p, d, a, scope } = fixture()
  const before = structuredClone(p)
  const copy = manuscriptCopy(scope, noSelection, new Map())
  const raw = manifest({ active: copy.id, projects: [copy] })
  expect(raw).not.toMatch(/私有|本地更新题名|新数据|得分 64|实测一|private|payload/)
  const archive = decodeManifest(raw)
  expect(archive.files).toEqual([])
  const [project] = archive.projects
  const out = currentDraft(project)
  expect(project.view).toBe('write')
  expect(project.drafts).toHaveLength(1)
  expect(out.versions).toEqual([])
  expect(out.id).not.toBe(d.id)
  expect(out.blocks.map((b) => b.text)).toEqual(d.blocks.map((b) => b.text))
  expect(out.blocks[0].section).toBe(true)
  expect(out.blocks[1].source).toEqual({
    paperId: a.id,
    page: 7,
    quote: '',
    rect: { x: 0, y: 0, w: 0.5, h: 0.2 },
  })
  expect(out.blocks[1].extraSources?.[0].page).toBe(3)
  expect(out.blocks[2].web?.url).toBe('https://openreview.net/forum?id=Test')
  const bib = asBib(project, out)
  for (const item of ['引用时题名', 'stableKey', '已归档文献', '网页依据']) expect(bib).toContain(item)
  expect(p).toEqual(before)
})

it('仅附在用且可用的原件和结果，按冻结结果重建关联，不随已变更的实验外发', () => {
  const { a, b, c, run, scope } = fixture()
  expect(scope).toMatchObject({ missingPdfs: 1, missingRuns: 1 })
  const copy = manuscriptCopy(
    scope,
    { pdfs: new Set([a.id, b.id, c.id]), runs: new Set([run.id, 'fail', 'unrelated']) },
    new Map(),
  )
  const raw = manifest({ active: copy.id, projects: [copy] })
  expect(raw).not.toMatch(/私有|本地更新题名|新数据|private|payload/)
  const {
    files,
    projects: [p],
  } = decodeManifest(raw)
  expect(files).toEqual([{ id: a.id, size: a.size }])
  expect(p.papers[0]).toMatchObject({
    title: '引用时题名',
    tags: '',
    method: '',
    page: 1,
    fileName: 'reference-1.pdf',
  })
  expect(p.runs).toHaveLength(1)
  expect(p.runs[0]).toMatchObject({ result: '得分 64', config: '', log: '' })
  const out = currentDraft(p)
  expect(out.blocks[1].runId).toBe(p.runs[0].id)
  expect(out.blocks[1].runIds).toBeUndefined()
  expect(out.blocks[2].runIds).toEqual([p.runs[0].id])
  expect(out.frozenRuns?.[0].id).toBe(p.runs[0].id)
})

it('插图不可用时阻止生成残缺文稿', () => {
  const { scope } = fixture()
  scope.draft.blocks[1].figure = true
  expect(() => manuscriptCopy(scope, noSelection, new Map())).toThrow('第 2 段插图缺失')
})
