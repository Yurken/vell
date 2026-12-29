import { describe, it, expect, vi } from 'vitest'
import { createProject, currentProject, emptyWorkspace } from '../../shared/model'
import type { Database } from './storage'
import { WorkspaceStore } from './store'
import { prepareConflict } from './conflict'

async function pair() {
  const w = emptyWorkspace()
  w.projects.push(createProject('另一个项目'))
  let raw = JSON.stringify(w)
  let revision = 2
  const update: Database['save'] = async (v, s) => {
    if (v !== revision) throw Error('workspace_conflict')
    raw = s
    return ++revision
  }
  const save = vi.fn(update)
  const db: Database = {
    load: async () => ({ revision, data: raw }),
    save,
    readPdf: vi.fn(),
    storePdf: vi.fn(),
  }
  const a = new WorkspaceStore(db),
    b = new WorkspaceStore(db)
  await a.init()
  await b.init()
  a.edit((w) => {
    w.theme = 'dark'
    currentProject(w).question = '窗口甲'
    w.settings.baseUrl = 'http://localhost/visible-only-in-a'
  })
  await a.flush()
  b.edit((w) => {
    w.theme = 'light'
    currentProject(w).question = '窗口乙'
    currentProject(w).assistantDraft = '未发送的问题'
  })
  expect(await b.flush()).toBe(false)
  return {
    a,
    b,
    save,
    update,
    read: () => JSON.parse(raw) as typeof w,
    preview: async () => prepareConflict(await b.conflictSnapshot()),
  }
}

describe('双窗口恢复', () => {
  it('仅追加改过的项目，保留本机设置、未发送问题，清空旧会话边界并继续编辑', async () => {
    const { b, read, preview } = await pair()
    const before = read()
    const plan = await preview()
    expect(plan.settingsChanged).toBe(true)
    expect(plan.added).toHaveLength(1)
    expect(plan.added[0].sessionId).not.toBe(currentProject(before).sessionId)
    expect(plan.added[0].messages.at(-1)).toMatchObject({
      question: '未发送的问题',
      excludeFromHistory: true,
    })
    expect(plan.added[0].assistantDraft).toBeUndefined()
    await b.resolveConflict(plan)
    expect(b.dirty()).toBe(false)
    expect(read().projects.slice(0, 2)).toEqual(before.projects)
    expect(read().settings).toEqual(before.settings)
    expect(read().theme).toBe('dark')
    expect(currentProject(read()).question).toBe('窗口乙')
    b.editProject(read().active, (p) => {
      p.question = '继续'
    })
    expect(await b.flush()).toBe(true)
    expect(currentProject(read()).question).toBe('继续')
    expect(read().projects[0].question).toBe('窗口甲')
  })
  it('预览后任意窗口继续写入均需重新确认，不会覆盖先保存的内容', async () => {
    const { a, b, preview, read } = await pair()
    const plan = await preview()
    a.edit((w) => {
      currentProject(w).question = '甲更新'
    })
    await a.flush()
    await expect(b.resolveConflict(plan)).rejects.toThrow('workspace_conflict')
    const pending = await preview()
    b.edit((w) => {
      currentProject(w).question = '乙更新'
    })
    await expect(b.resolveConflict(pending)).rejects.toThrow('草稿已变化')
    expect(currentProject(read()).question).toBe('甲更新')
    expect(b.get().status).toBe('conflict')
    await b.resolveConflict(await preview())
    expect(currentProject(read()).question).toBe('乙更新')
  })
  it('保存副本时的本机新编辑仍保存在冲突窗口，避免覆盖和重复提交', async () => {
    const { b, preview, save, update, read } = await pair()
    const plan = await preview()
    let finish!: () => void
    const pending = new Promise<void>((r) => {
      finish = r
    })
    save.mockImplementationOnce(async (v, s) => {
      await pending
      return update(v, s)
    })
    const result = b.resolveConflict(plan)
    await expect(b.resolveConflict(plan)).rejects.toThrow()
    b.edit((w) => {
      currentProject(w).question = '后到的文字'
    })
    finish()
    await expect(result).rejects.toThrow('副本已保存')
    expect(currentProject(read()).question).toBe('窗口乙')
    expect(currentProject(b.get().data!).question).toBe('后到的文字')
    expect(b.dirty()).toBe(true)
  })
  it('未完成的对话阻止恢复，磁盘写入失败能重新核对', async () => {
    const { a, b, preview, save, read } = await pair()
    a.edit((w) => {
      currentProject(w).messages.push({ id: 'x', sessionId: 's', question: '研究', answer: '', busy: true })
    })
    await a.flush()
    await expect(preview()).rejects.toThrow('对话')
    a.edit((w) => {
      currentProject(w).messages[0].busy = false
    })
    await a.flush()
    save.mockRejectedValueOnce(Error('disk full'))
    await expect(b.resolveConflict(await preview())).rejects.toThrow('disk full')
    expect(read().projects).toHaveLength(2)
    await b.resolveConflict(await preview())
    expect(read().projects).toHaveLength(3)
  })
  it('相同项目不生成重复副本，单独载入也检查本机修订号', async () => {
    const { a, b, preview, read, save } = await pair()
    b.edit((w) => {
      w.projects = read().projects
    })
    const plan = await preview()
    expect(plan.added).toEqual([])
    a.edit((w) => {
      w.hiddenTabs = ['notes']
    })
    await a.flush()
    await expect(b.resolveConflict(plan)).rejects.toThrow('workspace_conflict')
    const n = save.mock.calls.length
    await b.resolveConflict(await preview())
    expect(save).toHaveBeenCalledTimes(n)
    expect(b.get().data).toEqual(read())
  })
})
