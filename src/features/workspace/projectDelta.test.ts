import { expect, it, vi } from 'vitest'
import { currentProject, createProject, emptyWorkspace } from '../../shared/model'
import { createPaper } from './shared'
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
