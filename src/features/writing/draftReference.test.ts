import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { createProject, currentDraft, newBlock, newDraft, type Draft } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { citeKey } from '../library/keys'
import { removePaper } from '../library/removal'
import { updateDraftTimes } from '../research/timeline'
import { archivedChecks, checks } from '../submission/materials'
import { submittedMarkdown } from '../submission/shared'
import { exportWord } from '../word/export'
import { createPaper } from '../workspace/shared'
import { changes } from './changes'
import { draftReference, referenceProblem, saveReference } from './draftReference'
import { DraftHistory } from './history'
import { copyScope } from './manuscriptCopy'
import { asMarkdown, makeSnapshot, references, restoreDraft } from './shared'
import { asBib, asTex } from './texWriter'
import { applyUpdates, updates } from './versionEvidence'

const id = 'a'.repeat(64)
const source = { paperId: id, page: 4, quote: '私有原句' }
const revised = {
  id,
  title: '修订题名',
  authors: '赵明',
  year: '2026',
  venue: '研究学报',
  doi: '10.2000/test',
  bibKey: 'Zhao2026',
}

function setup() {
  const p = createProject('项目')
  const d = currentDraft(p)
  const paper = {
    ...createPaper(id, '私有路径.pdf', 100),
    title: '库中题名',
    tags: '私有标签',
    abstract: '私有摘要',
  }
  p.papers.push(paper)
  d.blocks = [{ ...newBlock('研究结果'), extraSources: [{ ...source }] }]
  const base = draftReference(p, d, id)!
  return { p, d, paper, base }
}

it('仅冻结本稿白名单字段，保留原稿和送审稿，书目变更进入校验、版本对比和各类导出', async () => {
  const { p, d, base } = setup()
  const submitted = makeSnapshot(d, p)
  p.submissions = [
    { id: 's', venue: '', deadline: '', status: '已投稿', draftId: d.id, snapshot: submitted, comments: [] },
  ]
  const old = structuredClone(p)
  expect(base.live).toEqual(base.reference)
  expect(base.live).not.toBe(base.reference)
  expect(JSON.stringify(base)).not.toContain('私有')
  expect(checks(p, d)[2].items[0].category).toBe('书目信息不全')
  const next = {
    ...revised,
    title: '  修订题名  ',
    doi: 'https://doi.org/10.2000/test',
    fileName: '私有文件名',
    abstract: '私有摘要',
  }
  expect(referenceProblem(p, base, next)).toBe('')
  expect(saveReference(p, base, next)).toBe(true)
  expect(saveReference(p, base, next)).toBe(false)
  next.title = '后续修改'
  expect(d.frozenPapers).toEqual([revised])
  expect(d.versions).toHaveLength(1)
  expect(d.versions[0]).toMatchObject({ label: '修改书目前', papers: [{ title: '库中题名' }] })
  expect(p.submissions).toEqual(old.submissions)
  expect(p.papers).toEqual(old.papers)
  expect(d.blocks).toEqual(old.drafts[0].blocks)
  expect(changes(d.versions[0], p, d).map((r) => r.label)).toEqual(['书目'])
  expect(checks(p, d)[2].items).toEqual([])
  expect(archivedChecks(submitted)[2].items[0].category).toBe('书目信息不全')
  expect(submittedMarkdown(submitted)).toContain('库中题名')
  expect(references(p, restoreDraft(d.versions[0]))[0].title).toBe('库中题名')
  expect(copyScope(p, d).refs).toEqual([revised])
  expect(asMarkdown(p, d)).toContain('修订题名，第 4 页')
  expect(asTex(p, d)).toContain('\\cite[p.~4]{Zhao2026}')
  expect(asBib(p, d)).toContain('@misc{Zhao2026,')
  const word = strFromU8(unzipSync(await exportWord(p, d))['word/document.xml'])
  for (const output of [word, asBib(p, d), asTex(p, d)]) {
    expect(output).toContain('修订题名')
    expect(output).not.toMatch(/私有|库中题名/)
  }
  const saved = decodeManifest(manifest({ active: p.id, projects: [p] })).projects[0]
  expect(currentDraft(saved).frozenPapers).toEqual([revised])
})

it('明确目标可为非活动稿，撤销和重做只改目标稿，显式更新才能重新跟随文献库', () => {
  const { p, d } = setup()
  const target = restoreDraft(makeSnapshot(d, p))
  p.drafts.push(target)
  p.papers[0].title = '新的库中题名'
  const base = draftReference(p, target, id)!
  expect(base.reference.title).toBe('库中题名')
  expect(base.live?.title).toBe('新的库中题名')
  const previous = structuredClone(p)
  expect(saveReference(p, base, revised)).toBe(true)
  expect(currentDraft(p)).toBe(d)
  expect(d).toEqual(previous.drafts[0])
  const history = new DraftHistory()
  updateDraftTimes(previous, p, (before, after) => history.track(previous, p, before, after))
  expect(history.can(p, 'undo')).toBe(false)
  p.draftId = target.id
  expect(history.travel(p, 'undo')).toBeDefined()
  expect(references(p, target)[0].title).toBe('库中题名')
  expect(history.travel(p, 'redo')).toBeDefined()
  expect(references(p, target)).toEqual([revised])
  expect(applyUpdates(p, updates(p, target), ['paper:' + id])).toBe(true)
  expect(references(p, target)[0].title).toBe('新的库中题名')
  expect(target.versions[0].papers).toEqual([revised])
})

it('无原件和缺失书目时能补录，不新增文献或改动页码，保留其他冻结项', async () => {
  const { p, d } = setup()
  p.papers = []
  const keep = { ...revised, id: 'other' }
  d.frozenPapers = [keep]
  const base = draftReference(p, d, id)!
  expect(base).toMatchObject({ missing: true, reference: { id, title: '', authors: '', year: '', doi: '' } })
  expect(base.live).toBeUndefined()
  await expect(exportWord(p, d)).rejects.toThrow('缺少来源')
  expect(saveReference(p, base, revised)).toBe(true)
  expect(d.versions[0].papers).toEqual([])
  expect(d.frozenPapers).toEqual([keep, revised])
  expect(d.blocks[0].extraSources).toEqual([source])
  expect(p.papers).toEqual([])
  expect(checks(p, d)[2].items.map((h) => h.category)).toEqual(['原文缺失'])
  expect(await exportWord(p, d)).toBeInstanceOf(Uint8Array)
})

it('移除的原件可引用既有题录，不提供文献库候选，拒绝网页、无引用对象和历史稿', () => {
  const { p, d } = setup()
  expect(removePaper(p, id)).toBe(true)
  const base = draftReference(p, d, id)!
  expect(base.live).toBeUndefined()
  expect(base.reference.title).toBe('库中题名')
  expect(saveReference(p, base, revised)).toBe(true)
  expect(p.removedPapers![0].paper.title).toBe('库中题名')
  expect(draftReference(p, d.versions[0] as unknown as Draft, id)).toBeUndefined()
  expect(draftReference(p, structuredClone(d), id)).toBeUndefined()
  expect(draftReference(p, d, 'unrelated')).toBeUndefined()
  d.blocks[0].web = { ...revised, url: 'https://example.org', accessed: '', quote: '网页原文' }
  expect(draftReference(p, d, id)).toBeUndefined()
  delete d.blocks[0].web
  d.frozenPapers![0].url = 'https://example.org'
  expect(draftReference(p, d, id)).toBeUndefined()
})

type Setup = ReturnType<typeof setup>
const stale: [string, (data: Setup) => void][] = [
  ['项目切换', ({ p }) => (p.id = 'new')],
  ['活动文稿切换', ({ p }) => (p.draftId = 'new')],
  ['文稿删除', ({ p }) => (p.drafts = [])],
  ['来源移除', ({ d }) => delete d.blocks[0].extraSources],
  ['来源页码改变', ({ d }) => d.blocks[0].extraSources![0].page++],
  ['库中题名变化', ({ paper }) => (paper.title = '新题名')],
  ['转为冻结引用', ({ d, base }) => (d.frozenPapers = [base.reference])],
  [
    '修改编辑目标',
    ({ p, base }) => {
      const other = newDraft('另一稿')
      other.blocks = structuredClone(p.drafts[0].blocks)
      p.drafts.push(other)
      base.draftId = other.id
    },
  ],
]
it.each(stale)('%s 时不写入也不新增版本', (_, mutate) => {
  const data = setup()
  mutate(data)
  const { p, base } = data
  const before = structuredClone(p)
  expect(referenceProblem(p, base, revised)).not.toBe('')
  expect(saveReference(p, base, revised)).toBe(false)
  expect(p).toEqual(before)
})

it('排除无改动、空题名、越权字段和非法引用键；无关阅读状态不阻止提交', () => {
  const { p, base, paper } = setup()
  expect(referenceProblem(p, base, { ...base.reference, title: ' 库中题名 ' })).toBe('书目未修改。')
  const before = structuredClone(p)
  for (const patch of [
    { title: ' ' },
    { id: 'another' },
    { url: 'https://example.org' },
    { accessed: '2021-10-01' },
    { authors: '坏\0字段' },
    { bibKey: 'a b' },
    { bibKey: 'a'.repeat(81) },
  ])
    expect(saveReference(p, base, { ...revised, ...patch })).toBe(false)
  expect(p).toEqual(before)
  paper.page++
  paper.tags = '更新标签'
  expect(saveReference(p, base, revised)).toBe(true)
})

it('按本稿的实际引用键去重，保留旧冲突的自动解重，未使用文献不占用本稿的键', () => {
  const { p, d, paper } = setup()
  paper.bibKey = 'old'
  const other = { ...createPaper('b'.repeat(64), '第二篇.pdf', 20), bibKey: 'Old' }
  const auto = createPaper('c'.repeat(64), '第三篇.pdf', 20)
  const missing = 'e'.repeat(64)
  p.papers.push(other, auto, { ...createPaper('d'.repeat(64), '未引用.pdf', 20), bibKey: revised.bibKey })
  for (const paperId of [other.id, auto.id, missing])
    d.blocks.push({ ...newBlock('第二处'), source: { ...source, paperId } })
  const base = draftReference(p, d, id)!
  expect(saveReference(p, base, { ...base.reference, authors: '新作者' })).toBe(true)
  expect(asBib(p, d)).toContain('@misc{Old-2,')
  const pinned = draftReference(p, d, id)!
  for (const bibKey of ['OLD', 'old-2', citeKey(auto.id).toUpperCase(), citeKey(missing)])
    expect(referenceProblem(p, pinned, { ...revised, bibKey })).toContain('已使用')
  expect(saveReference(p, pinned, revised)).toBe(true)
})
