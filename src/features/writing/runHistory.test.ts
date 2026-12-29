import { expect, it, vi } from 'vitest'
import { currentDraft, currentProject, emptyWorkspace, type Project, type Run } from '../../shared/model'
import { WorkspaceStore } from '../workspace/store'
import { writeDraft } from '../workspace/edits'
import { replaceCitations } from './citationEdit'
import { canUndoChange, undoChange } from './passage'
import { runChoice } from './runCitations'

const run: Run = {
  id: 'r1',
  created: 1,
  name: '复现',
  config: '训练 10 轮',
  result: '80%',
  log: '初始日志',
  seed: '1',
}

async function setup(linked = true, frozen = false) {
  const workspace = emptyWorkspace()
  const initial = currentProject(workspace)
  initial.runs = [run, { ...run, id: 'r2', seed: '2' }]
  const draft = currentDraft(initial)
  draft.blocks = [
    { id: 'b1', text: '原文', runId: linked ? run.id : undefined },
    { id: 'b2', text: '其他段落' },
  ]
  if (frozen) draft.frozenRuns = [{ id: run.id, result: '旧值', name: '送审时' }]
  let data = JSON.stringify(workspace)
  const db = {
    load: async () => ({ data, revision: 0 }),
    readPdf: vi.fn(),
    storePdf: vi.fn(),
    save: async (revision: number, next: string) => {
      data = next
      return revision + 1
    },
  }
  const store = new WorkspaceStore(db)
  await store.init()
  const project = () => currentProject(store.get().data!)
  const edit = (mutate: (p: Project) => void) => store.editProject(initial.id, mutate)
  const link = (add: boolean) =>
    edit((p) => {
      const d = currentDraft(p)
      const changes = add ? { add: [runChoice(p.runs[0])], remove: [] } : { add: [], remove: [run.id] }
      expect(replaceCitations(p, d, d.blocks[0], [], changes)).toBe(true)
    })
  const history = store.draftHistory
  return {
    store,
    edit,
    link,
    project,
    draft: () => currentDraft(project()),
    can: (dir: 'undo' | 'redo') => history.can(project(), dir),
    travel: (dir: 'undo' | 'redo') => edit((p) => history.travel(p, dir)),
    restart: async () => {
      await store.flush()
      await store.init()
    },
  }
}

it('撤销插入后只更改日志和路径仍能重做，实测值变化后不能重做', async () => {
  const s = await setup(false)
  s.link(true)
  s.travel('undo')
  s.edit((p) => {
    Object.assign(p.runs[0], { log: '另一份日志', repository: '/new/path' })
    p.runs[1].result = '同名但无关'
  })
  expect(s.can('redo')).toBe(true)
  s.travel('redo')
  expect(s.draft().blocks[0].runId).toBe(run.id)
  s.travel('undo')
  s.edit((p) => {
    p.runs[0].result = '90%'
  })
  expect(s.can('redo')).toBe(false)
  s.travel('redo')
  expect(s.draft().blocks[0]).toEqual({ id: 'b1', text: '原文' })
  await s.store.flush()
})

it('移除后实验已删除或条件变动时，仍可撤销无关编辑且不会恢复过期的单步撤销', async () => {
  for (const field of ['删除', 'seed', 'sampleCount', 'unit', 'status']) {
    const s = await setup()
    s.link(false)
    expect(canUndoChange(s.draft())).toBe(true)
    s.edit(writeDraft(s.draft().id, { blockId: 'b2', text: '修订其他段落', offset: 6 }))
    s.edit((p) => {
      if (field === '删除') p.runs.shift()
      else
        Object.assign(p.runs[0], {
          [field]: field === 'status' ? '失败' : field === 'sampleCount' ? 30 : '2',
        })
    })
    expect(s.draft().lastRewrite).toBeUndefined()
    expect(s.can('undo')).toBe(true)
    s.travel('undo')
    expect(s.draft().blocks[1].text).toBe('其他段落')
    expect(s.draft().lastRewrite).toBeUndefined()
    expect(s.can('undo')).toBe(false)
    s.travel('undo')
    expect(s.draft().blocks[0].runId).toBeUndefined()
    expect(s.can('redo')).toBe(true)
    s.travel('redo')
    expect(s.draft().blocks[1].text).toBe('修订其他段落')
    await s.restart()
    expect(canUndoChange(s.draft())).toBe(false)
  }
})

it('重启后保留的单步修改也随实验修改失效，但不受日志修改影响', async () => {
  const s = await setup()
  s.link(false)
  await s.restart()
  expect(s.can('undo')).toBe(false)
  s.edit((p) => {
    p.runs[0].log = '只改日志'
  })
  expect(canUndoChange(s.draft())).toBe(true)
  s.edit((p) => {
    p.runs[0].result = '新的结果'
  })
  await s.restart()
  s.edit((p) => undoChange(currentDraft(p), p.messages))
  expect(s.draft().blocks[0].runId).toBeUndefined()
})

it('恢复冻结记录时保持当时值，当前实验改动不阻止撤销', async () => {
  const s = await setup(true, true)
  s.link(false)
  s.edit((p) => {
    p.runs[0].result = '新的结果'
  })
  expect(s.can('undo')).toBe(true)
  s.travel('undo')
  expect(s.draft().blocks[0].runId).toBe(run.id)
  expect(s.draft().frozenRuns?.[0].result).toBe('旧值')
  expect(s.project().runs[0].result).toBe('新的结果')
  await s.store.flush()
})

it('移除多项来源中的一条后，该记录变化不能通过回退复活，也不丢其余关联', async () => {
  const s = await setup()
  s.edit((p) => {
    const b = currentDraft(p).blocks[0]
    delete b.runId
    b.runIds = ['r1', 'r2']
  })
  s.link(false)
  s.edit((p) => {
    p.runs[0].config = '另一个设置'
  })
  expect(s.can('undo')).toBe(false)
  s.travel('undo')
  expect(s.draft().blocks[0]).toEqual({ id: 'b1', text: '原文', runId: 'r2' })
  await s.store.flush()
})

it('仅检查正文实际使用的实验插图，移除该图后禁止重做', async () => {
  const s = await setup(false)
  const image = { id: 'png', name: '图一.png', size: 48, kind: 'png' } as const
  s.edit((p) => {
    p.runs[0].attachments = [image, { ...image, id: 'unused' }]
    Object.assign(currentDraft(p).blocks[0], { runId: run.id, image, figure: true })
  })
  s.travel('undo')
  s.edit((p) => {
    p.runs[0].attachments!.pop()
  })
  expect(s.can('redo')).toBe(true)
  s.edit((p) => {
    p.runs[0].attachments = []
  })
  expect(s.can('redo')).toBe(false)
  s.travel('redo')
  expect(s.draft().blocks[0].image).toBeUndefined()
  await s.store.flush()
})
