import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProject, currentProject, emptyWorkspace } from '../../shared/model'
import { createPaper, travel } from './shared'
import { panelTabs } from '../assistant/panelTabs'
import type { Database, RecordState } from './storage'
import { WorkspaceStore } from './store'

function localDatabase(initial: RecordState = { revision: 0, data: null }) {
  let saved = initial
  const commit: Database['save'] = async (revision, data) => {
    if (revision !== saved.revision) throw new Error('workspace_conflict')
    saved = { revision: revision + 1, data }
    return saved.revision
  }
  const save = vi.fn(commit)
  const db: Database = {
    load: async () => saved,
    save,
    readPdf: vi.fn(),
    storePdf: vi.fn(),
  }
  function holdNextSave() {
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
  async function open() {
    const store = new WorkspaceStore(db)
    await store.init()
    return store
  }
  return { open, save, holdNextSave }
}

describe('WorkspaceStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('启动时跳过失效的页面，保留研究计划、有效标签和阅读位置，不写回项目', async () => {
    const w = emptyWorkspace()
    const p = currentProject(w)
    const paper = createPaper('a'.repeat(64), 'paper.pdf', 12)
    const pdf = 'pdf:' + paper.id
    const saved = {
      ...p,
      view: 'plan',
      tabs: ['plan', 'notes', pdf, 'home', 'git', 'pdf:missing', 'home'],
      recent: ['tools', 'write'],
      pinned: ['plan', 'notes'],
      history: {
        back: [{ tab: 'notes', offset: 85, returnTo: 'plan' }, { tab: 'tools' }],
        forward: [{ tab: 'pdf:missing' }, { tab: 'git' }],
      },
      papers: [paper],
      planId: 'selected',
      plans: [{ id: 'selected', kind: '任务', done: false, date: '', versions: [] }],
    }
    const other = { ...createProject('另一个项目'), view: pdf, tabs: ['tools'], papers: [paper] }
    const data = JSON.stringify({ ...w, projects: [saved, other] })
    const { open, save } = localDatabase({ revision: 1, data })
    const store = await open()
    const [active, second] = store.get().data!.projects
    expect(active.view).toBe('home')
    expect(panelTabs(active.view)).toEqual(['assist', 'recent', 'notes'])
    expect(active.tabs).toEqual(['notes', pdf, 'home', 'git'])
    expect(active.pinned).toEqual(['notes'])
    expect(active.recent).toEqual(['write'])
    expect(active.history?.forward).toEqual([{ tab: 'git' }])
    expect(active.plans).toEqual(saved.plans)
    expect(active.planId).toBe(saved.planId)
    expect(second).toMatchObject({ view: pdf, tabs: [pdf] })
    const copy = structuredClone(active)
    expect(travel(copy, 'back')).toEqual({ tab: 'notes', offset: 85 })
    expect(copy.scrolls.notes).toBe(85)
    expect(store.dirty()).toBe(false)
    await store.flush()
    expect(save).not.toHaveBeenCalled()
  })

  it('isolates project changes without cloning other open projects', async () => {
    const { open } = localDatabase()
    const store = await open()
    store.edit((w) => {
      w.projects.push(createProject('其他项目'))
    })
    const before = store.get().data!
    store.editProject(before.active, (p) => {
      p.name = '当前项目'
    })
    const next = store.get().data!
    expect(currentProject(next).name).toBe('当前项目')
    expect(currentProject(before).name).not.toBe('当前项目')
    expect(next.projects[1]).toBe(before.projects[1])
    expect(await store.flush()).toBe(true)
  })
  it('coalesces typing and saves edits made during a write against the new revision', async () => {
    const { open, save, holdNextSave } = localDatabase()
    const store = await open()
    const release = holdNextSave()
    const finish = holdNextSave()
    store.edit((w) => {
      currentProject(w).name = '实验'
    })
    store.edit((w) => {
      currentProject(w).name = '实验记录'
    })
    await vi.advanceTimersByTimeAsync(249)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][1]).toContain('实验记录')
    expect(store.dirty()).toBe(true)

    store.edit((w) => {
      w.theme = 'dark'
    })
    store.edit((w) => {
      currentProject(w).name = '最终记录'
    })
    const closed = vi.fn()
    const flush = store.flush().then(closed)
    expect(save).toHaveBeenCalledTimes(1)
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(save.mock.calls.map(([revision]) => revision)).toEqual([0, 1])
    expect(closed).not.toHaveBeenCalled()
    expect(store.get().status).toBe('saving')
    finish()
    await flush
    expect(closed).toHaveBeenCalledWith(true)
    expect(store.get().status).toBe('ready')
    expect(store.dirty()).toBe(false)
    expect((await open()).get().data).toMatchObject({ theme: 'dark', projects: [{ name: '最终记录' }] })
  })

  it('keeps every flush waiting when a subscriber edits just as a save completes', async () => {
    const { open, holdNextSave, save } = localDatabase()
    const store = await open()
    const release = holdNextSave()
    const finish = holdNextSave()
    store.edit((w) => {
      w.theme = 'dark'
    })
    const unsubscribe = store.subscribe(() => {
      if (store.get().status !== 'ready') return
      unsubscribe()
      store.edit((w) => {
        w.theme = 'light'
      })
    })
    const closed = vi.fn()
    const saving = store.flush()
    const closing = store.flush().then(closed)
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(2)
    expect(closed).not.toHaveBeenCalled()
    finish()
    expect(await saving).toBe(true)
    await closing
    expect(closed).toHaveBeenCalledWith(true)
    expect((await open()).get().data?.theme).toBe('light')
  })

  it('keeps newer edits on failure and retries only the latest snapshot at the original revision', async () => {
    const { open, save } = localDatabase()
    const store = await open()
    save.mockRejectedValueOnce(new Error('disk full'))
    store.edit((w) => {
      w.theme = 'light'
    })
    const first = store.flush()
    store.edit((w) => {
      w.theme = 'dark'
    })
    expect(await Promise.all([first, store.flush()])).toEqual([false, false])
    store.edit((w) => {
      currentProject(w).question = '新问题'
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledTimes(1)
    expect(store.get().status).toBe('error')
    expect(store.dirty()).toBe(true)
    expect(await store.flush()).toBe(true)
    expect(save.mock.calls.map(([revision]) => revision)).toEqual([0, 0])
    expect((await open()).get().data).toMatchObject({ theme: 'dark', projects: [{ question: '新问题' }] })
    expect(store.get().error).toBeUndefined()
    expect(store.dirty()).toBe(false)
  })

  it('preserves a conflicting draft for export without overwriting the newer window', async () => {
    const { open, save } = localDatabase({ revision: 5, data: JSON.stringify(emptyWorkspace()) })
    const first = await open()
    const second = await open()
    first.edit((w) => {
      currentProject(w).name = '已保存'
    })
    expect(await first.flush()).toBe(true)
    second.edit((w) => {
      currentProject(w).name = '本地草稿'
    })
    expect(await second.flush()).toBe(false)
    second.edit((w) => {
      currentProject(w).question = '尚未保存'
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await second.flush()).toBe(false)
    expect(second.get()).toMatchObject({
      status: 'conflict',
      data: { projects: [{ name: '本地草稿', question: '尚未保存' }] },
    })
    expect(second.dirty()).toBe(true)
    expect(save.mock.calls.map(([revision]) => revision)).toEqual([5, 5])
    expect((await open()).get().data?.projects[0].name).toBe('已保存')
  })

  it('also recognizes the native conflict string and blocks retries', async () => {
    const { open, save } = localDatabase()
    const store = await open()
    save.mockRejectedValueOnce('workspace_conflict')
    store.edit((w) => {
      w.theme = 'dark'
    })
    expect(await store.flush()).toBe(false)
    expect(store.get()).toMatchObject({ status: 'conflict', data: { theme: 'dark' } })
    expect(await store.flush()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('restores partial answers in inactive projects and only stops interrupted messages', async () => {
    const { open, save } = localDatabase()
    const store = await open()
    const partial = {
      id: 'm1',
      question: '实验记录在哪里？',
      answer: '见第 3 页的',
      busy: true,
      source: { paperId: 'paper', page: 3, quote: '实验记录' },
      tools: ['read_page'],
    }
    const complete = { id: 'm2', question: '样本量？', answer: '32', busy: false }
    store.edit((w) => {
      currentProject(w).messages.push(partial)
      const next = createProject('第二项研究')
      next.messages.push(complete)
      w.projects.push(next)
      w.active = next.id
    })
    expect(await store.flush()).toBe(true)
    const reopened = await open()
    const data = reopened.get().data!
    expect(data.projects[0].messages).toEqual([
      { ...partial, busy: false, error: '任务已中断，已保留部分结果' },
    ])
    expect(currentProject(data).messages).toEqual([complete])
    expect(reopened.dirty()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('does not replace an unreadable workspace with an empty one', async () => {
    const { open, save } = localDatabase({ revision: 9, data: '{"schema":2}' })
    const store = await open()
    expect(store.get()).toMatchObject({ status: 'error', data: null })
    store.edit((w) => {
      w.theme = 'light'
    })
    expect(await store.flush()).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('publishes restored projects only after commit and drains edits made while restoring', async () => {
    const { open, holdNextSave, save } = localDatabase()
    const store = await open()
    const base = store.get().data!
    const copy = createProject('副本')
    const release = holdNextSave()
    const saving = store.appendCopies(base, [copy], copy.id, save)
    const closing = store.flush()
    store.edit((w) => {
      w.theme = 'dark'
    })
    expect(store.get().data?.projects).toHaveLength(1)
    expect(store.dirty()).toBe(true)
    release()
    await saving
    expect(await closing).toBe(true)
    expect(save.mock.calls.map(([v]) => v)).toEqual([0, 1])
    const restored = (await open()).get().data!
    expect(restored.theme).toBe('dark')
    expect(currentProject(restored)).toEqual(copy)
    expect(restored.projects[0]).toEqual(base.projects[0])
  })

  it('keeps the received manuscript on disk and the latest local edits if the destination changed during commit', async () => {
    const { open, save, holdNextSave } = localDatabase()
    const store = await open()
    const base = store.get().data!
    const release = holdNextSave()
    const saving = store.commitAddition(
      base,
      (w) => {
        if (w.active !== base.active) throw new Error('目标项目已切换')
        return { ...w, projects: w.projects.map((p) => ({ ...p, name: '已导入文稿' })) }
      },
      save,
    )
    store.edit((w) => {
      const other = createProject('另一个项目')
      w.projects = [other]
      w.active = other.id
    })
    release()
    await expect(saving).rejects.toThrow('新内容已保存')
    expect(await store.flush()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    const { local, saved, record } = await store.conflictSnapshot()
    expect(saved).toEqual(base)
    expect(currentProject(local).name).toBe('另一个项目')
    expect(JSON.parse(record.data!).projects[0].name).toBe('已导入文稿')
  })

  it('rejects stale previews, competing writers and failed PDF restores without publishing copies', async () => {
    const { open, save } = localDatabase()
    const store = await open()
    const base = store.get().data!
    const copy = createProject('副本')
    save.mockRejectedValueOnce(new Error('disk full'))
    await expect(store.appendCopies(base, [copy], copy.id, save)).rejects.toThrow('disk full')
    expect(store.get().data).toBe(base)
    expect(store.dirty()).toBe(false)
    await save(0, JSON.stringify(emptyWorkspace()))
    await expect(store.appendCopies(base, [copy], copy.id, save)).rejects.toThrow('workspace_conflict')
    expect(store.get().data).toBe(base)
    store.edit((w) => {
      w.theme = 'light'
    })
    await expect(store.appendCopies(base, [copy], copy.id, save)).rejects.toThrow('工作区已变化')
    expect(save).toHaveBeenCalledTimes(3)
  })
})
