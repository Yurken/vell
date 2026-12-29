import { expect, test } from 'vitest'
import { currentProject, emptyWorkspace, type Run } from '../../shared/model'
import { createPlot } from '../plots/model'
import { WorkspaceStore } from '../workspace/store'
import { createServer } from './server'
import type { Args } from './access'

async function session(privateRecords: boolean) {
  const workspace = emptyWorkspace()
  const p = currentProject(workspace)
  const run: Run = {
    id: 'first',
    name: '实验组',
    config: '',
    result: '指标 7',
    created: 1,
    repository: '/private/example/hidden_path',
    log: 'hidden_log',
    codeSnapshotId: 'hidden_code',
  }
  p.runs.push(
    run,
    { ...run, id: 'second', repository: 'https://user:hidden_token@github.com/group/repo' },
    {
      ...run,
      id: 'third',
      repository: 'https://github.com/group/repo.git?token=hidden_token#hidden_fragment',
    },
    { ...run, id: 'fourth', repository: 'C:\\hidden_path\\lab' },
  )
  p.codeSnapshots = [{ id: 'hidden_code', name: '程序', files: [], created: 1 }]
  p.plots = [createPlot('hidden_chart', 'x,hidden_column\n1,2', 'hidden_table.csv')]
  p.messages.push(
    { id: 'a', question: '正常提问', answer: '正常回答' },
    { id: 'b', question: '隔离提问', answer: '隔离回答', excludeFromHistory: true },
    { id: 'c', question: '旧记录', answer: '隔离材料', materialLabels: ['旧附件'] },
    { id: 'd', question: '失败', answer: '部分结果', error: '失败' },
  )
  const draft = p.drafts[0]
  const snapshot = { ...draft, runs: [run], created: 1 }
  draft.versions = [snapshot]
  draft.frozenRuns = [run]
  p.submissions.push({
    id: 'submission',
    draftId: draft.id,
    venue: '期刊',
    comments: [],
    status: '已投稿',
    deadline: '',
    snapshot,
    venueUrl: 'https://example.org/journal?token=hidden_token',
  })
  let data = JSON.stringify(workspace)
  const store = new WorkspaceStore({
    load: async () => ({ data, revision: 1 }),
    save: async (version, value) => {
      data = value
      return version + 1
    },
    storePdf: async () => {},
    readPdf: async () => new Uint8Array(),
  })
  await store.init()
  const handle = createServer(store, { projectId: p.id, privateRecords, write: true }, () => true)
  const send = (method: string, params: Args) => handle({ jsonrpc: '2.0', id: 1, method, params })
  const call = (tool: string, args: Args = {}) =>
    send('tools/call', { name: 'vell_' + tool, arguments: { projectId: p.id, ...args } })
  const resource = (kind: string) => send('resources/read', { uri: 'vell://projects/' + p.id + '/' + kind })
  return { call, resource, store }
}

test.each([false, true])('实验仅共享规范仓库地址，搜索与快照遵循相同范围，私有授权 %s', async (allowed) => {
  const { call, resource } = await session(allowed)
  const outputs = [
    await call('list_runs'),
    await call('get_record', { collection: 'runs', id: 'first' }),
    await resource('runs'),
  ]
  const raw = JSON.stringify(outputs)
  expect(raw).toContain('https://github.com/group/repo')
  expect(raw).toContain('指标 7')
  expect(raw).not.toMatch(/hidden_path|hidden_token|hidden_fragment/)
  expect(raw.includes('hidden_log')).toBe(allowed)
  expect(raw.includes('hidden_code')).toBe(allowed)
  for (const query of ['hidden_path', 'hidden_token', 'hidden_fragment', 'hidden_chart', 'hidden_column', 'hidden_table']) {
    expect(await call('search', { query })).toMatchObject({ result: { structuredContent: { total: 0 } } })
  }
  expect(await call('search', { query: 'hidden_log' })).toMatchObject({
    result: { structuredContent: { total: allowed ? 4 : 0 } },
  })
  for (const kind of ['drafts', 'submissions']) {
    const serialized = JSON.stringify([await call('list_' + kind), await resource(kind)])
    expect(serialized).toContain('指标 7')
    expect(serialized).not.toContain('hidden_')
  }
})

test('仅在授权后共享完整非隔离回合，按 ID 读取也不能访问隔离回答', async () => {
  const normal = await session(false)
  for (const kind of ['messages', 'code']) {
    expect(await normal.resource(kind)).toMatchObject({ error: { code: -32002 } })
    expect(await normal.call('get_record', { collection: kind, index: 0 })).toMatchObject({
      result: { isError: true },
    })
  }
  const { call, resource } = await session(true)
  for (const answer of [await resource('messages'), await call('list_messages')]) {
    expect(JSON.stringify(answer)).toContain('正常回答')
    expect(JSON.stringify(answer)).not.toMatch(/隔离|部分结果/)
  }
  expect(await call('get_record', { collection: 'messages', id: 'b' })).toMatchObject({
    result: { isError: true },
  })
})

test('普通写权限不能改私有实验字段，修订公开结果后原始字段仍能重新载入', async () => {
  const { call, store } = await session(false)
  for (const args of [{ log: '写入' }, { codeSnapshotId: 'hidden_code' }]) {
    expect(await call('save_run', { runId: 'second', ...args })).toMatchObject({ result: { isError: true } })
  }
  expect(await call('save_run', { runId: 'second', result: '指标 8' })).toMatchObject({
    result: { structuredContent: { runId: 'second' } },
  })
  await store.init()
  expect(currentProject(store.get().data!).runs[1]).toMatchObject({
    result: '指标 8',
    log: 'hidden_log',
    codeSnapshotId: 'hidden_code',
    repository: 'https://user:hidden_token@github.com/group/repo',
  })
})
