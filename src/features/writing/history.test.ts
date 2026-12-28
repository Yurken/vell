import { expect, it } from 'vitest'
import { createProject, currentDraft, newDraft, type Project, type Draft } from '../../shared/model'
import { DraftHistory, markTyping } from './history'
import { updateDraftTimes } from '../research/timeline'
import { restructure } from './structure'

function session() {
  const history = new DraftHistory()
  let project = createProject('课题')
  function edit(change: (d: Draft, p: Project) => void, time = 0) {
    const p = structuredClone(project)
    change(currentDraft(p), p)
    updateDraftTimes(project, p, (old, d) => history.track(project, p, old, d, time))
    project = p
  }
  function go(direction: 'undo' | 'redo') {
    edit((_, p) => history.travel(p, direction))
  }
  return {
    history,
    edit,
    go,
    get p() {
      return project
    },
    get d() {
      return currentDraft(project)
    },
  }
}
it('切稿、切页和保留独立版本不改变撤销粒度，重做只操作目标稿件', () => {
  const s = session(),
    id = s.d.id
  s.edit((d) => {
    d.blocks[0].text = '待复核'
  })
  s.edit((d, p) => {
    d.versions.push({ id: 'v', title: '送审', created: 23, blocks: structuredClone(d.blocks) })
    d.memo = '待查'
    const other = newDraft('附录')
    p.drafts.push(other)
    p.draftId = other.id
  })
  s.edit((d) => {
    d.title = '附录 A'
  })
  s.go('undo')
  expect(s.d.title).toBe('附录')
  s.edit((_, p) => {
    p.draftId = id
  })
  s.go('undo')
  expect(s.d.blocks[0].text).toBe('')
  expect(s.d.versions[0].blocks[0].text).toBe('待复核')
  expect(s.d.memo).toBe('待查')
  s.go('redo')
  expect(s.d.blocks[0].text).toBe('待复核')
  expect(s.p.drafts[1].title).toBe('附录')
})
it('跨模块采纳提案，撤销时只恢复相关状态，禁止复活已删除的会话', () => {
  const s = session()
  s.edit((d, p) => {
    p.messages.push({
      id: 'm',
      answer: '回复',
      question: 'q',
      proposal: {
        id: 'p',
        target: d.blocks[0].id,
        baseline: '',
        draftId: d.id,
        status: 'pending',
        text: '建议',
      },
    })
  })
  s.edit((d, p) => {
    d.blocks[0].text = '建议'
    p.messages[0].proposal!.status = 'applied'
    d.lastRewrite = { before: { id: d.blocks[0].id, text: '' }, after: structuredClone(d.blocks[0]) }
  })
  expect(s.history.label(s.p)).toBe('撤销修改')
  s.go('undo')
  expect(s.p.messages[0].proposal?.status).toBe('pending')
  expect(s.d.lastRewrite).toBeUndefined()
  s.go('redo')
  expect(s.p.messages[0].proposal?.status).toBe('applied')
  s.edit((_, p) => {
    p.messages = []
  })
  s.go('undo')
  s.go('redo')
  expect(s.d.blocks[0].text).toBe('建议')
  expect(s.p.messages).toEqual([])
})
it('键入合并有时间与光标边界，分离引用来源，编辑后丢弃旧的重做', () => {
  const s = session()
  const id = s.d.blocks[0].id
  for (const [i, t] of [0, 120, 1700].entries())
    s.edit((d) => {
      markTyping(d, id, i, i + 1)
      d.blocks[0].text += '甲'
    }, t)
  s.go('undo')
  expect(s.d.blocks[0].text).toBe('甲甲')
  s.go('undo')
  expect(s.d.blocks[0].text).toBe('')
  s.go('redo')
  s.edit((d) => {
    d.blocks[0].source = { paperId: 'a', page: 7, quote: '引文' }
  })
  s.edit((_, p) => {
    restructure(p, id, 'split', 1)
  })
  expect(s.d.blocks[1].source?.page).toBe(7)
  s.go('undo')
  expect(s.d.blocks).toHaveLength(1)
  expect(s.d.blocks[0].source?.quote).toBe('引文')
  s.edit((d) => {
    d.blocks[0].text = '重写'
  })
  expect(s.history.can(s.p, 'redo')).toBe(false)
})
it('新版本冲突不能覆盖，历史有上限并随项目清除', () => {
  const s = session()
  for (let i = 1; i <= 95; i++)
    s.edit((d) => {
      d.title = String(i)
    })
  for (let i = 0; i < 81; i++) s.go('undo')
  expect(s.d.title).toBe('15')
  s.go('redo')
  const newer = structuredClone(s.p)
  currentDraft(newer).title = '其他窗口的标题'
  expect(s.history.travel(newer, 'undo')).toBeUndefined()
  expect(currentDraft(newer).title).toBe('其他窗口的标题')
  s.edit((d) => {
    d.title = '重新保存'
  })
  expect(s.history.can(s.p, 'undo')).toBe(true)
  s.history.prune([])
  expect(s.history.can(s.p, 'undo')).toBe(false)
})
