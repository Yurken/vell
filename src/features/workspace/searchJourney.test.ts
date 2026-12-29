import { describe, it, expect, vi } from 'vitest'
import { createProject, emptyWorkspace } from '../../shared/model'
import { WorkspaceStore } from './store'
import { transferSearch, takeSearch } from './searchJourney'

const trail = { origin: 'origin', position: { query: '查询', current: 'hit', top: 120 } }
describe('跨项目检索导航', () => {
  it('仅匹配一次跳转，错目标或失败后不能在下次普通切换中复用', () => {
    const hit = { tab: 'write' as const, title: '段落', category: '文稿', draftId: 'draft' }
    expect(transferSearch('target', trail, () => false, hit)).toBe(false)
    expect(takeSearch('target')).toBeUndefined()
    transferSearch('target', trail, () => true, hit)
    expect(takeSearch('other')).toBeUndefined()
    expect(takeSearch('target')).toBeUndefined()
    transferSearch('target', trail, () => true, hit)
    expect(takeSearch('target')).toEqual({ destination: 'target', trail, hit })
    expect(takeSearch('target')).toBeUndefined()
    transferSearch('origin', trail, () => true)
    expect(takeSearch('origin')?.trail.position).toEqual(trail.position)
  })
  it('项目切换只替换活动 ID，原项目文稿光标、正文和版本按原引用保留，查询不写入本地数据', async () => {
    const workspace = emptyWorkspace()
    const source = workspace.projects[0],
      target = createProject('目标项目')
    workspace.projects.push(target)
    source.view = 'write'
    source.tabs.push('write')
    const draft = source.drafts[0]
    draft.blocks[0].text = '文本位置'
    draft.cursor = { blockId: draft.blocks[0].id, offset: 2 }
    const save = vi.fn(async (revision: number, text: string) => {
      expect(text).not.toContain('私密查询')
      return revision + 1
    })
    const store = new WorkspaceStore({
      load: async () => ({ revision: 1, data: JSON.stringify(workspace) }),
      save,
      readPdf: vi.fn(),
      storePdf: vi.fn(),
    })
    await store.init()
    const before = store.get().data!
    expect(store.activateProject('other', target.id)).toBe(false)
    expect(store.activateProject(source.id, 'missing')).toBe(false)
    expect(store.dirty()).toBe(false)
    const route = { origin: source.id, position: { query: '私密查询', top: 0 } }
    expect(transferSearch(target.id, route, () => store.activateProject(source.id, target.id))).toBe(true)
    expect(takeSearch(target.id)?.trail).toEqual(route)
    const after = store.get().data!
    expect(after.active).toBe(target.id)
    expect(after.projects).toBe(before.projects)
    expect(after.projects[0].drafts[0].cursor).toEqual(draft.cursor)
    expect(store.activateProject(target.id, source.id)).toBe(true)
    expect(store.get().data).toEqual(before)
    expect(await store.flush()).toBe(true)
    expect(save).toHaveBeenCalledOnce()
  })
})
