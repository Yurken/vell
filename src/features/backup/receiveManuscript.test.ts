import { expect, it } from 'vitest'
import {
  createProject,
  currentDraft,
  currentProject,
  emptyWorkspace,
  newBlock,
  newDraft,
  type Project,
} from '../../shared/model'
import { createPaper, currentLocation, newNote, travel } from '../workspace/shared'
import { copyScope, manuscriptCopy } from '../writing/manuscriptCopy'
import { copies, decodeManifest, inventory, manifest } from './shared'
import { addManuscript, receivedManuscript, receivePlan } from './receiveManuscript'

const [a, b, c, d, e] = [...'abcde'].map((ch) => ch.repeat(64))
const png = { id: 'f'.repeat(64), kind: 'png' as const, size: 77, name: '私有图片.png' }
const title = '观察报告'
const page = (paperId: string, n = 1) => ({ paperId, page: n, quote: '私有原句', start: 1, end: 5 })

function sample() {
  const p = createProject('私有名称')
  p.papers = [a, b, c].map((id, i) => ({
    ...createPaper(id, '私有.pdf', 100 + i),
    title: '引用题名',
    tags: '私有标签',
  }))
  p.runs = ['一', '二'].map((name, i) => ({
    id: '私有实验' + i,
    name,
    result: '测量 ' + (i + 1),
    config: '私有参数',
    log: '私有日志',
    created: 1,
  }))
  p.notes.push(newNote('私有笔记'))
  const draft = currentDraft(p)
  draft.title = title
  draft.blocks = [
    {
      ...newBlock('正文'),
      source: page(a),
      extraSources: [page(a, 3), page(b), page(c), page(d), page(e)],
      runId: p.runs[1].id,
      runIds: [p.runs[0].id],
    },
    {
      ...newBlock('网页'),
      web: {
        id: '私有编号',
        title: '出处',
        authors: '甲',
        year: '2024',
        doi: '',
        url: 'https://example.org/test?token=private',
        accessed: '2025-04-01',
        quote: '私有摘录',
      },
      runId: p.runs[1].id,
    },
    { ...newBlock('插图一'), figure: true, embedded: true, image: png },
    { ...newBlock('插图二'), figure: true, embedded: true, image: png },
  ]
  const scope = copyScope(p, draft)
  return manuscriptCopy(
    scope,
    { pdfs: new Set([a, b, c]), runs: new Set(p.runs.map((r) => r.id)) },
    new Map([
      [2, png],
      [3, png],
    ]),
  )
}
function preview(copy: Project, marked = false) {
  const base = emptyWorkspace()
  base.projects[0].name = title
  base.projects.push(createProject(title + '（副本）'))
  const raw = manifest({ active: copy.id, projects: [copy] }, marked ? 'manuscript' : undefined)
  return copies(base, decodeManifest(raw)).projects
}
it.each([false, true])('带标记 %s 的单稿重建文稿、段落、网页和结果关联，保留必要图件与多页定位', (marked) => {
  const [source] = preview(sample(), marked)
  const before = structuredClone(source)
  expect(source.name).toBe(title + '（副本 2）')
  const safe = receivedManuscript([source])!
  expect(safe.name).toBe(title)
  expect(source).toEqual(before)
  expect(safe.id).not.toBe(source.id)
  const draft = currentDraft(safe),
    old = currentDraft(source)
  expect(draft.id).not.toBe(old.id)
  expect(draft.blocks.every((row, i) => row.id !== old.blocks[i].id)).toBe(true)
  expect(draft.blocks[0].extraSources?.[0]).toEqual({ paperId: a, page: 3, quote: '' })
  expect(draft.blocks[1].web?.id).not.toBe(old.blocks[1].web?.id)
  expect(draft.frozenPapers?.some((ref) => ref.id === draft.blocks[1].web?.id)).toBe(true)
  expect(draft.blocks[1].web?.url).toBe('https://example.org/test')
  expect(safe.runs[0].id).not.toBe(source.runs[0].id)
  expect(draft.blocks[0].runId).toBe(safe.runs[0].id)
  expect(draft.blocks[1].runId).toBe(safe.runs[0].id)
  expect(draft.blocks[0].runIds).toEqual([safe.runs[1].id])
  expect(draft.frozenRuns?.map((r) => r.id)).toEqual(safe.runs.map((r) => r.id))
  expect(inventory([safe])).toEqual(inventory([source]))
  expect(inventory([safe]).filter((file) => file.kind === 'png')).toEqual([
    { id: png.id, size: png.size, kind: 'png' },
  ])
  expect(draft.blocks[2].image?.id).toBe(draft.blocks[3].image?.id)
  expect(JSON.stringify(safe)).not.toMatch(/私有|private/)
})
it('没有书目或原件也允许保留页码，重导后仍可作为单稿接收', () => {
  const p = createProject('项目')
  const draft = currentDraft(p)
  draft.blocks = [{ ...newBlock('仅页码'), source: page(a, 3) }]
  const emit = (project: Project) =>
    manuscriptCopy(copyScope(project, currentDraft(project)), { pdfs: new Set(), runs: new Set() }, new Map())
  const first = receivedManuscript(preview(emit(p)))!
  const again = receivedManuscript(preview(emit(first), true))!
  expect(currentDraft(again).frozenPapers).toEqual([])
  expect(currentDraft(again).blocks[0].source).toEqual({ paperId: a, page: 3, quote: '' })
  expect(receivePlan(p, again)).toMatchObject({ missingPdfs: 1, addedPdfs: 0 })
})
it('标记不能把普通备份或新增的私有字段、未引用附件、悬空实验伪装成单稿', () => {
  expect(receivedManuscript(preview(createProject('普通备份'), true))).toBeUndefined()
  expect(receivedManuscript([sample(), sample()])).toBeUndefined()
  const edits: ((p: Project) => unknown)[] = [
    (p) => p.notes.push(newNote('私有')),
    (p) => p.drafts.push(newDraft('另一个稿件')),
    (p) => (p.assistantDraft = '问题'),
    (p) => (p.drafts[0].memo = '便签'),
    (p) => p.drafts[0].versions.push({ id: 'old', title: '历史', blocks: [newBlock('旧文')], created: 1 }),
    (p) => (p.papers[0].fileName = '/home/private/paper.pdf'),
    (p) => (p.papers[0].tags = '私有标签'),
    (p) => p.papers.push(createPaper(e, 'reference-4.pdf', 10)),
    (p) => (p.runs[0].config = '私有配置'),
    (p) => (p.runs[0].log = '私有日志'),
    (p) => (p.runs[0].attachments = [{ ...png, id: '1'.repeat(64) }]),
    (p) => (p.drafts[0].blocks[0].runIds = ['absent']),
    (p) => (p.drafts[0].blocks[0].source!.quote = '不应携带'),
    (p) => (p.drafts[0].blocks[0].noteId = 'n'),
    (p) => (p.drafts[0].blocks[1].web!.url = 'https://example.org/?token=private'),
    (p) => (p.drafts[0].blocks[2].image!.name = 'private.png'),
    (p) =>
      p.drafts[0].frozenPapers!.push({ id: '0'.repeat(64), title: '其他', authors: '乙', year: '', doi: '' }),
    (p) => Object.assign(p.drafts[0].blocks[2], { unknown: { private: 1 } }),
  ]
  for (const edit of edits) {
    const forged = sample()
    edit(forged)
    expect(receivedManuscript(preview(forged, true)), String(edit)).toBeUndefined()
  }
})
it('跨项目导入保留本机书目与已移除项，副本重名递增，写入重放不换 ID，后退能恢复原有分屏', () => {
  const w = emptyWorkspace(),
    target = createProject('目标')
  w.projects.push(target)
  const old = currentDraft(target)
  old.title = title
  old.cursor = { blockId: old.blocks[0].id, offset: 0 }
  target.drafts.push(newDraft(title + '（副本）'))
  target.papers = [
    { ...createPaper(a, '本机.pdf', 100), title: '本机题名', tags: '本机标签' },
    createPaper(d, '仅本机.pdf', 100),
  ]
  target.removedPapers = [{ paper: createPaper(b, '已移除.pdf', 101), topicIds: [], removed: 2 }]
  target.view = 'write'
  target.tabs.push('write')
  target.split = { paperId: a, page: 3, zoom: 1, scroll: 0.5 }
  target.history = { back: [{ tab: 'notes' }], forward: [] }
  target.scrolls.write = 120
  const before = structuredClone(w)
  const safe = receivedManuscript(preview(sample()))!
  const expected = {
    draftTitle: title + '（副本 2）',
    sharedPdfs: 2,
    addedPdfs: 1,
    missingPdfs: 2,
    results: 2,
  }
  expect(receivePlan(target, safe)).toEqual(expected)
  const apply = (base = before) => addManuscript(base, target.id, safe)
  const next = apply(w)
  expect(next).toEqual(apply(w))
  expect(w).toEqual(before)
  expect(next.projects[0]).toBe(w.projects[0])
  const p = currentProject(next)
  expect(p.id).toBe(target.id)
  expect(p.removedPapers).toEqual(target.removedPapers)
  expect(p.papers.map((r) => r.id)).toEqual([a, d, c])
  expect(p.papers[0]).toEqual(target.papers[0])
  expect(currentDraft(p).frozenPapers?.[0].title).toBe('引用题名')
  expect(p.draftId).toBe(safe.draftId)
  expect(currentDraft(p).title).toBe(expected.draftTitle)
  expect(p.runs).toEqual(safe.runs)
  expect(p.history?.back[0]).toEqual({ tab: 'notes' })
  expect(currentLocation(p).offset).toBe(0)
  expect(travel(p, 'back')).toEqual(currentLocation(target))
  expect(currentLocation(p)).toEqual(currentLocation(target))
  expect(travel(p, 'forward')?.draftId).toBe(safe.draftId)
  const live = structuredClone(before)
  live.projects[1].notes.push(newNote('并行修改'))
  expect(currentProject(apply(live)).notes[0].text).toBe('并行修改')
})
it('目标删除、同 ID 尺寸冲突、文稿与实验 ID 冲突均不写入', () => {
  const w = emptyWorkspace(),
    p = currentProject(w),
    safe = receivedManuscript(preview(sample()))!
  const apply = () => addManuscript(w, p.id, safe)
  expect(() => addManuscript(w, '不存在', safe)).toThrow('目标项目')
  p.papers.push(createPaper(a, '同名.pdf', 23))
  expect(receivePlan(p, safe).error).toBeTruthy()
  expect(apply).toThrow()
  p.papers = []
  p.runs = [safe.runs[0]]
  expect(apply).toThrow('已有相同标识')
  p.runs = []
  const old = currentDraft(p).blocks[0]
  old.runId = safe.runs[0].id
  expect(apply).toThrow('已有相同标识')
  delete old.runId
  p.papers.push(createPaper(png.id, '同标识但格式不同.pdf', png.size))
  expect(apply).toThrow()
  p.papers = []
  const first = apply()
  expect(() => addManuscript(first, p.id, safe)).toThrow('已有相同标识')
  expect(w.projects[0].drafts).toHaveLength(1)
  safe.drafts[0].memo = '预览后出现的隐私字段'
  expect(apply).toThrow('独立的文稿副本')
})
