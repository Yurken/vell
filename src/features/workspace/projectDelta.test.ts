import { expect, it, vi } from 'vitest'
import { currentProject, createProject, emptyWorkspace } from '../../shared/model'
import { createPaper } from './shared'
import { reconcileProjects, recoverSession } from './projectRecovery'
import { workspaceDelta } from './projectDelta'
import { WorkspaceStore } from './store'
import { writeDraft } from './edits'
import type { Database } from './storage'
function workspace() {
  const w = emptyWorkspace()
  w.projects.push(createProject('B'))
  const a = currentProject(w)
  a.papers.push(createPaper('pdf', 'file.pdf', 4))
  a.codeSnapshots = [
    { id: 'c', name: 'source', created: 1, files: [{ path: 'x', text: 'x'.repeat(1_000_000), sha256: 'x' }] },
  ]
  a.drafts[0].versions = [
    { id: 'v', created: 1, title: 'old', blocks: [{ id: 'b', text: 'a'.repeat(1_000_000) }] },
  ]
  return w
}
it('仅滚动、缩放或编辑时，IPC 不携带代码、历史快照和其他项目', () => {
  const w = workspace()
  const a = w.projects[0]
  const b = { ...a, papers: [{ ...a.papers[0], zoom: 1.25, page: 2 }], scrolls: { notes: 100 } }
  const view = workspaceDelta(w, { ...w, projects: [b, w.projects[1]] })!
  expect(view.updates).toHaveLength(1)
  expect(view.updates[0]).toMatchObject({
    id: a.id,
    fields: {},
    remove: [],
    view: { positions: [{ id: 'pdf', zoom: 1.25, page: 2 }], scrolls: { notes: 100 } },
  })
  expect(Object.keys(view.updates[0].fields)).toHaveLength(0)
  expect(JSON.stringify(view).length).toBeLessThan(500)
  writeDraft(a.draftId, { blockId: a.drafts[0].blocks[0].id, text: '正文', offset: 2 })(b)
  const draft = workspaceDelta(w, { ...w, projects: [b, w.projects[1]] })!
  expect(draft.updates[0].keepVersions).toBe(true)
  expect(JSON.stringify(draft).length).toBeLessThan(1000)
  expect(JSON.stringify(draft)).toContain('正文')
})
it('普通编辑跳过未改动的深拷贝，包含历史或书目修改时保留数据', () => {
  const w = workspace()
  const next = structuredClone(w)
  next.projects[0].drafts[0].versions[0].title = '换标题'
  next.projects[0].papers[0].title = '修订'
  const delta = workspaceDelta(w, next)!
  expect(delta.updates).toHaveLength(1)
  expect(delta.updates[0].keepVersions).toBeUndefined()
  expect(Object.keys(delta.updates[0].fields).sort()).toEqual(['drafts', 'papers'])
  next.theme = 'dark'
  expect(workspaceDelta(w, next)).toBeUndefined()
})

it('导图随项目正文增量保存，仅切换节点不重发整图', () => {
  const w = workspace()
  const next = structuredClone(w)
  const p = currentProject(next)
  const nodes = [
    { id: 'root', topic: '研究问题' },
    { id: 'a', topic: '', parentId: 'root' },
  ]
  p.mindMaps = [{ id: 'm', updated: 1, nodes }]
  p.mindMapId = 'm'
  p.mindNodeId = 'root'
  expect(workspaceDelta(w, next)?.updates).toEqual([
    { id: p.id, fields: { mindMaps: p.mindMaps, mindMapId: 'm', mindNodeId: 'root' }, remove: [] },
  ])
  const selected = structuredClone(next)
  currentProject(selected).mindNodeId = 'a'
  expect(workspaceDelta(next, selected)?.updates).toEqual([
    { id: p.id, fields: { mindNodeId: 'a' }, remove: [] },
  ])
  const styled = structuredClone(selected)
  const map = currentProject(styled).mindMaps![0]
  map.style = 'paper'
  map.layout = 'down'
  expect(workspaceDelta(selected, styled)?.updates).toEqual([
    { id: p.id, fields: { mindMaps: [map] }, remove: [] },
  ])
})

it('不同项目并发保存后重载最新数据，再保存设置不会覆盖另一窗口', async () => {
  const w = workspace()
  const remote = structuredClone(w)
  remote.projects[0].name = 'A 编辑'
  remote.projects[1].name = 'B 编辑'
  remote.active = remote.projects[1].id
  const load = vi
    .fn()
    .mockResolvedValueOnce({ data: JSON.stringify(w), revision: 1, incremental: true })
    .mockResolvedValueOnce({ data: JSON.stringify(remote), revision: 3, incremental: true })
  const saveDelta = vi.fn().mockResolvedValue(3)
  const save = vi.fn().mockResolvedValue(4)
  const db: Database = { load, save, saveDelta, storePdf: vi.fn(), readPdf: vi.fn() }
  const store = new WorkspaceStore(db)
  await store.init()
  store.editProject(w.active, (p) => {
    p.name = 'A 编辑'
  })
  expect(await store.flush()).toBe(true)
  expect(saveDelta).toHaveBeenCalledWith(1, {
    updates: [{ id: w.active, fields: { name: 'A 编辑' }, remove: [] }],
  })
  expect(store.get().data!.projects[1].name).toBe('B 编辑')
  expect(store.get().data!.active).toBe(w.active)
  store.edit((x) => {
    x.theme = 'light'
  })
  expect(await store.flush()).toBe(true)
  expect(save).toHaveBeenCalledWith(3, expect.stringContaining('B 编辑'))
})

it('合并并发保存期间继续输入的段落，保留本机任务并隔离另一窗口的中断状态', () => {
  const writing = workspace()
  const task = { id: 'mine', question: 'q', answer: 'a', busy: true }
  writing.projects[0].messages.push(task)
  const remote = structuredClone(writing)
  remote.projects[1].messages.push({ ...task, id: 'other' })
  const live = structuredClone(writing)
  live.projects[0].drafts[0].blocks[0].text = '继续写'
  const result = reconcileProjects(writing, live, remote)
  expect(result.keep).toEqual([live.projects[0]])
  expect(result.data.projects[0].drafts[0].blocks[0].text).toBe('继续写')
  expect(result.data.projects[0].messages[0].busy).toBe(true)
  expect(result.data.projects[1].messages[0].busy).toBe(false)
  expect(remote.projects[1].messages[0].busy).toBe(true)
  live.projects[1].name = '另一处手改'
  expect(() => reconcileProjects(writing, live, remote)).toThrow('workspace_conflict')
  expect(workspaceDelta(remote, recoverSession(remote))!.updates).toHaveLength(2)
})
