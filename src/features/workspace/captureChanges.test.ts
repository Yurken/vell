import { it, expect, vi } from 'vitest'
import { createProject, currentProject, emptyWorkspace, type Workspace } from '../../shared/model'
import { removePaper } from '../library/removal'
import { captureChange, captureIssue } from './captureChanges'
import { projectNames } from './projectNames'
import { createPaper, travel } from './shared'
import { WorkspaceStore } from './store'
import type { Database } from './storage'

const image = { id: 'pdf', name: '截图.pdf', size: 480 }
const text = [{ text: '个人摘录' }]
const create = { id: '', name: '新课题', label: '' }
const choice = (base: Workspace, id = base.active) => ({
  id,
  name: '',
  label: projectNames(base.projects).get(id)!,
})
function initial() {
  const w = emptyWorkspace()
  const origin = currentProject(w)
  origin.view = 'write'
  origin.tabs.push('write')
  origin.drafts[0].blocks[0].text = '原正文'
  w.projects.push(createProject(origin.name))
  return w
}
async function fixture() {
  let record = { revision: 0, data: JSON.stringify(initial()) }
  const commit: Database['save'] = async (revision, data) => {
    if (revision !== record.revision) throw Error('workspace_conflict')
    record = { revision: revision + 1, data }
    return record.revision
  }
  const save = vi.fn(commit)
  const store = new WorkspaceStore({ save, load: async () => record, readPdf: vi.fn(), storePdf: vi.fn() })
  await store.init()
  function hold() {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    save.mockImplementationOnce(async (...args) => {
      await gate
      return commit(...args)
    })
    return release
  }
  return { store, base: store.get().data!, save, hold, read: () => JSON.parse(record.data) as Workspace }
}

it('同名项目按标识定位，保留另一项目的编辑与目标项目返回位置', () => {
  const w = initial()
  const target = w.projects[1]
  target.noteFilter = '不应遮挡新笔记'
  const snapshot = structuredClone(w)
  const result = captureChange(w, w.active, choice(w, target.id), false, text)(w)
  expect(w).toEqual(snapshot)
  expect(result.active).toBe(target.id)
  expect(result.projects[0]).toBe(w.projects[0])
  const p = currentProject(result)
  expect(p).toMatchObject({ view: 'notes', noteFilter: '', noteId: p.notes[0].id })
  expect(p.notes[0].text).toBe(text[0].text)
  expect(travel(p, 'back')?.tab).toBe('home')
})

it('新建时拒绝空白与重名，导入或模型运行中不能切换，目标改名、移除或项目变化均拒绝', () => {
  const w = initial()
  const other = choice(w, w.projects[1].id)
  const here = choice(w)
  expect(captureIssue(w, w.active, here, true)).toBe('')
  for (const c of [create, other]) expect(captureIssue(w, w.active, c, true)).toMatch(/任务/)
  expect(captureIssue(w, w.active, { ...create, name: '  ' }, false)).toMatch(/名称/)
  expect(captureIssue(w, w.active, { ...create, name: '  我的研究  ' }, false)).toMatch(/同名/)
  expect(captureIssue(w, other.id, other, false)).toMatch(/切换/)
  w.projects[1].name = '其他'
  expect(() => captureChange(w, w.active, other, false, text)).toThrow(/变化/)
  w.projects.pop()
  expect(() => captureChange(w, w.active, other, false, text)).toThrow(/变化/)
  expect(w.projects[0].notes).toEqual([])
})

it('截图复用已存 PDF，恢复时沿用原文题名、对比表、主题与页码锚点', () => {
  const w = initial()
  const p = currentProject(w)
  const paper = createPaper(image.id, '原有标题.pdf', image.size)
  p.papers = [paper]
  p.comparisonIds = [paper.id]
  p.topics = [{ id: 'topic', name: '图像', entryIds: [paper.id] }]
  expect(removePaper(p, paper.id)).toBe(true)
  const saved = captureChange(w, w.active, choice(w), false, text, image)(w)
  expect(p.papers).toEqual([])
  expect(p.comparisonIds).toEqual([])
  expect(p.topics?.[0].entryIds).toEqual([])
  expect(p.removedPapers).toHaveLength(1)
  const restored = currentProject(saved)
  expect(restored.drafts).toBe(p.drafts)
  expect(restored.removedPapers).toEqual([])
  expect(restored.papers).toEqual([paper])
  expect(restored.comparisonIds).toEqual([paper.id])
  expect(restored.topics?.[0].entryIds).toEqual([paper.id])
  expect(restored.notes[0].source).toEqual({
    paperId: paper.id,
    page: 1,
    quote: '',
    rect: { x: 0, y: 0, w: 1, h: 1 },
  })
  const next = captureChange(saved, w.active, choice(saved), false, text, image)(saved)
  expect(currentProject(next).papers).toHaveLength(1)
  expect(currentProject(next).notes).toHaveLength(2)
})

it('跨页选区完整保留来源，不允许将原项目的锚点写进别处或保存已删除文献', () => {
  const w = initial()
  const p = currentProject(w)
  p.papers.push(createPaper('pdf', 'paper.pdf', image.size))
  const items = [7, 8].map((page) => ({
    text: '页' + page,
    source: { page, paperId: 'pdf', quote: '页' + page },
  }))
  const notes = currentProject(captureChange(w, p.id, choice(w), false, items)(w)).notes
  expect(notes.map((n) => n.source?.page)).toEqual([7, 8])
  expect(() => captureChange(w, p.id, create, false, items)).toThrow(/原项目/)
  p.papers = []
  expect(() => captureChange(w, p.id, choice(w), false, items)).toThrow(/文献/)
  expect(p.notes).toEqual([])
})

it('保存失败后不会建立空项目、文献或笔记，重试仅提交一次', async () => {
  const { base, store, save, read } = await fixture()
  const apply = captureChange(base, base.active, create, false, text, image)
  save.mockRejectedValueOnce(Error('disk full'))
  await expect(store.commitAddition(base, apply)).rejects.toThrow('disk full')
  expect(store.get().data).toBe(base)
  expect(store.dirty()).toBe(false)
  expect(read().projects).toHaveLength(2)
  await store.commitAddition(base, apply)
  expect(save).toHaveBeenCalledTimes(2)
  const w = read()
  expect(w.projects).toHaveLength(3)
  expect(currentProject(w).notes).toHaveLength(1)
  expect(currentProject(w).papers).toHaveLength(1)
  expect(currentProject(w).notes[0].source?.paperId).toBe(image.id)
  expect(store.get().data?.active).toBe(w.active)
})

it('提交前不切换，写入期间原项目与目标项目的同步变更均保留，重放不产生重复笔记', async () => {
  const { base, store, save, hold, read } = await fixture()
  const dest = choice(base, base.projects[1].id)
  const release = hold()
  const apply = captureChange(base, base.active, dest, false, text, image)
  const saving = store.commitAddition(base, apply)
  await expect(store.commitAddition(base, apply)).rejects.toThrow(/变化/)
  store.editProject(base.active, (p) => {
    p.question = '更新了问题'
  })
  store.editProject(dest.id, (p) => {
    p.notes.push({ id: 'parallel', text: '并行编辑', modified: 10 })
  })
  expect(store.get().data?.active).toBe(base.active)
  expect(store.get().data?.projects[1].papers).toEqual([])
  release()
  await saving
  expect(save.mock.calls.map(([v]) => v)).toEqual([0, 1])
  const saved = read()
  expect(saved.active).toBe(dest.id)
  expect(saved.projects[0].question).toBe('更新了问题')
  expect(currentProject(saved).notes.map((n) => n.text)).toEqual(['个人摘录', '并行编辑'])
  expect(currentProject(saved).notes[0].id).toBe(
    currentProject(JSON.parse(save.mock.calls[0][1])).notes[0].id,
  )
  expect(currentProject(saved).papers).toHaveLength(1)
})

it('多窗口写入冲突保留现有工作与本机更改，不发布新项目或覆盖其他窗口', async () => {
  const { store, base, hold, read, save } = await fixture()
  const release = hold()
  const saving = store.commitAddition(base, captureChange(base, base.active, create, false, text, image))
  await Promise.resolve()
  store.editProject(base.active, (p) => {
    p.question = '本地变更'
  })
  await save(0, JSON.stringify({ ...base, theme: 'dark' }))
  release()
  await expect(saving).rejects.toThrow('workspace_conflict')
  expect(store.get().status).toBe('conflict')
  expect(store.get().data?.projects).toHaveLength(2)
  expect(currentProject(store.get().data!).question).toBe('本地变更')
  expect(read().theme).toBe('dark')
  expect(currentProject(read()).notes).toEqual([])
  expect(await store.flush()).toBe(false)
})
