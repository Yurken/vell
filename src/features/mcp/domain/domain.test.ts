import { expect, test } from 'vitest'
import { currentProject, emptyWorkspace, createProject, type Workspace } from '../../../shared/model'
import { checklist } from '../../submission/revisions'
import { createPaper } from '../../workspace/shared'
import { WorkspaceStore } from '../../workspace/store'
import { writeTools } from './index'

const paperId = 'a'.repeat(64)
const source = { paperId, page: 2, quote: '原文' }
function call(w: Workspace, name: string, args: Record<string, unknown>) {
  const tool = writeTools.find((t) => t.name === 'vell_' + name)!
  return tool.apply(w, args) as Record<string, string>
}
function setup() {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.papers.push(createPaper(paperId, '参考文献.pdf', 1800))
  const write = (name: string, args: Record<string, unknown>) => call(w, name, { projectId: p.id, ...args })
  return { w, p, write }
}

test('写工具列表唯一且仅允许白名单字段，拒绝无项目、嵌套越权和非法对象类型', () => {
  const { w, p, write } = setup()
  const before = structuredClone(w)
  expect(new Set(writeTools.map((t) => t.name)).size).toBe(writeTools.length)
  for (const tool of writeTools) {
    expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
    if (tool.name !== 'vell_create_project') expect(tool.inputSchema.required).toContain('projectId')
    expect(() => tool.apply(w, {})).toThrow()
    expect(() => tool.apply(w, { projectId: p.id, settings: { offline: false } })).toThrow()
  }
  for (const bad of [
    { source: { ...source, page: 0 } },
    { source: { ...source, page: 1.5 } },
    { source: { ...source, quote: '' } },
    { source: { ...source, end: 9 } },
    { source: { ...source, paperId: 'other' } },
    { source: { ...source, secret: 'bad' } },
    { projectId: 'missing' },
    { text: ' ' },
    { text: null },
    { text: ['test'] },
    JSON.parse('{"__proto__":{"id":"bad"}}'),
  ])
    expect(() => write('save_note', { text: 'note', ...bad })).toThrow()
  expect(w).toEqual(before)
})

test('项目写入不切换活动项目，不改变全局配置；模板须用户启用', () => {
  const { w, p } = setup()
  const { projectId, draftId } = call(w, 'create_project', { name: '课题 A' })
  expect(() => call(w, 'create_project', { name: '课题 ａ' })).toThrow()
  call(w, 'update_project', { projectId, question: '问题' })
  const { memoryId } = call(w, 'save_memory', { projectId, text: '规则' })
  call(w, 'save_memory', { projectId, memoryId, text: '新规则' })
  call(w, 'save_template', { projectId, name: '阅读要点', text: '列出文章要点' })
  call(w, 'save_search', { projectId, query: 'Vell' })
  call(w, 'save_search', { projectId, query: 'vell' })
  expect(w.projects[0]).toMatchObject({
    id: projectId,
    question: '问题',
    draftId,
    assistantMemories: [{ id: memoryId, text: '新规则' }],
    promptTemplates: [{ disabled: true }],
    savedSearches: [{ query: 'Vell', seen: [] }],
  })
  expect(w.active).toBe(p.id)
  expect(p.assistantMemories).toBeUndefined()
  expect(w.settings).toEqual(emptyWorkspace().settings)
})

test('关联计划、全文批注、矩阵、精读与笔记，保存出处及版本，支持回收站恢复', () => {
  const { p, write } = setup()
  const { planId } = write('save_plan', { text: '验证假设', kind: '假设' })
  expect(() => write('save_plan', { planId, date: '2026-02-29' })).toThrow()
  write('link_plan_evidence', { planId, source, kind: '支持' })
  write('save_plan', { planId, done: true })
  expect(p.plans![0].versions).toHaveLength(2)
  expect(p.plans![0].versions[0].sources).toEqual([{ kind: '支持', source }])
  const { annotationId } = write('save_annotation', { source, note: '关键证据' })
  write('save_annotation', { source, kind: 'underline' })
  expect(p.papers[0].annotations).toMatchObject([{ id: annotationId, kind: 'underline', note: '关键证据' }])
  write('update_matrix', { paperId, field: 'method', text: '对比', source, checked: true, selected: true })
  expect(() => write('update_matrix', { paperId, field: 'method', text: '修订' })).toThrow()
  write('update_matrix', { paperId, field: 'method', text: '修订', confirm: true })
  expect(p.papers[0].checks?.method?.history?.[0]).toMatchObject({ text: '对比', source, selected: true })
  write('add_study', { paperId, start: 2, count: 1, task: '精读', text: '研究问题' })
  expect(p.papers[0].studies?.[0].text).toBe('研究问题')
  const { noteId } = write('save_note', { text: '笔记', source })
  const { versionId } = write('snapshot_note', { noteId, label: '初版' })
  expect(() => write('save_note', { noteId, expectedText: '非原文', text: '修改' })).toThrow()
  write('save_note', { noteId, text: '修改' })
  write('restore_note', { noteId, versionId })
  write('trash_note', { noteId })
  write('restore_note', { noteId })
  expect(p.notes[0]).toMatchObject({ text: '笔记', source })
})

test('文献按 DOI 去重、筛选及主题分类，恢复全文时还原原主题', () => {
  const { p, write } = setup()
  const { paperId: entry } = write('save_reference', { title: '书目', doi: 'https://doi.org/10.100/alpha' })
  expect(() => write('save_reference', { title: '另一份', doi: '10.100/alpha' })).toThrow()
  expect(() => write('screen_paper', { paperId: entry, status: 'excluded' })).toThrow()
  write('screen_paper', { paperId: entry, status: 'excluded', reason: '非目标数据集' })
  expect(p.candidates?.[0].screening?.status).toBe('excluded')
  const { topicId } = write('save_topic', { name: '主题' })
  write('file_paper', { topicId, paperId, action: 'attach' })
  write('trash_paper', { paperId })
  expect(p.papers).toHaveLength(0)
  write('restore_paper', { paperId })
  expect(p.topics?.[0].entryIds).toEqual([paperId])
})

test('实验计划、实测、笔记、段落及快照保留引用，拒绝覆盖已引用结果', () => {
  const { p, write } = setup()
  const active = p.draftId
  const { runId: plan } = write('save_run', { name: '实验计划', result: '预期' })
  expect(() => write('record_outcome', { runId: plan, status: '失败' })).toThrow()
  const { runId } = write('record_outcome', { runId: plan, result: '准确率 0.78' })
  expect(p.runs[0]).toMatchObject({ previousId: plan, expected: '预期', status: '已记录' })
  const { draftId } = write('save_draft', { title: '结果' })
  const { noteId } = write('save_note', { text: '方法', source })
  const { blockId } = write('save_paragraph', { draftId, text: '正文', noteId })
  write('add_citation', { draftId, blockId, runId })
  expect(() => write('save_run', { runId, result: '改动' })).toThrow()
  expect(() => write('add_citation', { draftId, blockId, source })).toThrow()
  const { versionId } = write('snapshot_draft', { draftId })
  write('save_paragraph', { draftId, blockId, text: '更新', expectedText: '正文' })
  expect(() => write('save_paragraph', { draftId, blockId, text: '再改', expectedText: '正文' })).toThrow()
  write('restore_draft', { draftId, versionId })
  expect(p.drafts[0].blocks).toMatchObject([{ text: '正文', noteId, runId, source }])
  expect(p.drafts[0].frozenRuns?.[0].id).toBe(runId)
  expect(p.draftId).toBe(active)
})

test('刊会、投稿、冻结、返修保留原轮次，核对后禁止修改归档记录', () => {
  const { p, write } = setup()
  const draftId = p.draftId
  const { blockId } = write('save_paragraph', { draftId, text: '正文' })
  write('save_venue', { name: '期刊', kind: 'journal' })
  const { submissionId } = write('save_submission', { draftId, venue: '期刊', letter: '投稿信' })
  const first = p.submissions[0]
  write('set_submission_check', { submissionId, checkId: checklist(first)[0].id, done: true })
  expect(first.checklist?.[0].done).toBe(true)
  write('freeze_submission', { submissionId })
  write('save_submission', { submissionId, letter: '修改' })
  expect(first.sentMaterials?.letter).toBe('投稿信')
  const { commentId } = write('save_review', { submissionId, blockId, text: '意见' })
  expect(() => write('save_review', { submissionId, commentId, resolved: true })).toThrow()
  write('save_review', { submissionId, commentId, reply: '已修订', resolved: true })
  write('advance_submission', { submissionId })
  expect(p.submissions[0]).toMatchObject({ previousId: submissionId, round: 2, comments: [] })
  expect(() => write('save_review', { submissionId, commentId, reply: '改动' })).toThrow()
  expect(first.comments[0].reply).toBe('已修订')
})

test('通过工作区保存再打开，其他项目无变更，写入失败不发布中间状态', async () => {
  const { w, p } = setup()
  w.projects.push(createProject('其他项目'))
  let data = JSON.stringify(w)
  const store = new WorkspaceStore({
    load: async () => ({ data, revision: 1 }),
    save: async (version, next) => {
      data = next
      return version + 1
    },
    storePdf: async () => {},
    readPdf: async () => new Uint8Array(),
  })
  await store.init()
  const before = store.get().data!
  expect(() => store.edit((next) => call(next, 'save_note', { projectId: p.id, text: '', source }))).toThrow()
  expect(store.get().data).toBe(before)
  store.edit((next) => call(next, 'save_note', { projectId: p.id, text: '跨会话内容', source }))
  expect(await store.flush()).toBe(true)
  await store.init()
  expect(currentProject(store.get().data!).notes[0]).toMatchObject({ text: '跨会话内容', source })
  expect(store.get().data?.projects[1]).toEqual(before.projects[1])
})
