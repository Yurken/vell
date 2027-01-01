import { afterEach, expect, it, vi } from 'vitest'
import { createProject } from '../../shared/model'
import { TaskAliases } from '../actions/aliases'
import { projectTool } from '../assistant/projectTools'
import { routedRecords } from '../mcp/searchRecords'
import { describeOverlap, overlapPage } from './overlap'
import { fuse, lexical } from './ranking'

const query = '如何降低推理延迟？'
const limited = '推理阶段改用算子融合后，响应时间从 25 毫秒降到 18 毫秒。'
const related = '降低推理延迟的办法。'
const unrelated = '明天开会。'

it('提示只描述已展示的词语，保留同义和跨语言候选', () => {
  const rows = [
    { snippet: unrelated, title: '降低推理延迟' },
    { snippet: 'Faster inference with fused kernels.' },
    { snippet: limited },
  ]
  expect(overlapPage(query, rows)).toEqual({
    limitedOverlap: true,
    items: [
      { ...rows[0], matchCaution: 'title_only' },
      { ...rows[1], matchCaution: 'no_keywords' },
      { ...rows[2], matchCaution: 'few_keywords', sharedKeywords: ['推理'] },
    ],
  })
  expect(overlapPage(query, [...rows, { snippet: related }])).not.toHaveProperty('limitedOverlap')
  expect(overlapPage(query, [])).toEqual({ items: [] })
  expect(describeOverlap(query, unrelated, '保密的推理资料')).toEqual({ matchCaution: 'title_only' })
  expect(describeOverlap('How can WE speed up inference?', 'Inference is slow.')).toEqual({
    matchCaution: 'few_keywords', sharedKeywords: ['inference'],
  })
  expect(describeOverlap('R28 MRR', limited, 'R28')).toEqual({})
  expect(describeOverlap('−0.30%', unrelated)).toEqual({})
  expect(describeOverlap('精', '提高精度')).toEqual({})
  expect(describeOverlap('loss', 'cross_loss')).toEqual({})
  expect(describeOverlap('精', '其他内容', '提高精度')).toEqual({ matchCaution: 'title_only' })
})

it('问句助词不能单独贡献关键词票，按三位小数表示为零的相似度不能贡献语义票', () => {
  const passages = ['如何安排组会', limited, 'How is the weather?'].map((text) => ({ material: { text } }))
  const words = lexical(query, passages)
  expect(words.words).toEqual([1])
  expect(lexical('how is the latency measured?', passages).words).toEqual([])
  expect(lexical('如何', passages).words).toEqual([0])
  expect(fuse(words, [{ index: 0, score: 0.00003 }, { index: 1, score: 0.00004 }])).toEqual([
    { index: 1, match: '关键词' },
  ])
})

function fixture(texts: string[], online = true) {
  const project = createProject('测试项目')
  project.notes = texts.map((text, index) => ({ id: 'n' + index, text, modified: 1 }))
  const ids = new TaskAliases(project)
  const signal = new AbortController().signal
  const access = { project, signal, ask: async () => true, ids, guard: () => {} }
  vi.stubGlobal('isTauri', online)
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ model: 'fixture', port: '11434' }) })
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {
    invoke: async (_: string, { input }: { input: string[] }) => input.map(() => [1, 0]),
  } })
  async function search(params: Record<string, unknown> = {}) {
    const args = { kind: 'note', query, ...params }
    const assistant = await projectTool(project, 'search_project', args, signal, ids.alias, {
      ...access, origin: 'Vell 助手',
    })
    const external = await routedRecords({ ...access, origin: '外部 MCP 客户端' }, { mode: 'auto', ...args })
    return [assistant.result, external]
  }
  return { search, project }
}

afterEach(() => vi.unstubAllGlobals())

it.each([true, false])('自动问句每页默认三条，助手和 MCP 提示仅取决于当前页，在线=%s', async (online) => {
  const { search } = fixture([related, limited, limited, limited], online)
  for (const result of await search()) {
    expect(result).toMatchObject({ nextOffset: 3, total: 4, mode: online ? 'hybrid' : 'keywords' })
    expect(result).not.toHaveProperty('limitedOverlap')
  }
  for (const result of await search({ offset: 3 }))
    expect(result).toMatchObject({
      limitedOverlap: true, nextOffset: null, total: 4,
      items: [{ snippet: limited, matchCaution: 'few_keywords', sharedKeywords: ['推理'] }],
    })
  for (const result of await search({ limit: 4 }))
    expect(result).toMatchObject({ total: 4, nextOffset: null })
})

it('关键词候选保留在混合检索的后续页，同一长记录反复命中不占满整页', async () => {
  const { search } = fixture([related.repeat(900), ...Array<string>(164).fill(related)])
  for (const result of await search({ offset: 160, limit: 4 }))
    expect(result).toMatchObject({ total: 165, nextOffset: 164 })
  for (const result of await search({ offset: 164, limit: 4 }))
    expect(result).toMatchObject({ total: 165, nextOffset: null, items: [{ snippet: related }] })
})

it('一条长记录的许多相似段落不挤掉后面的纯语义候选', async () => {
  const { search } = fixture([unrelated.repeat(3000), 'Fused kernels reduce inference time.'])
  for (const result of await search())
    expect(result).toMatchObject({ limitedOverlap: true, total: 2, nextOffset: null })
})

it('语义命中的空文稿标题不挤掉可回读的同一文稿正文', async () => {
  const { project, search } = fixture([])
  const text = 'Fused kernels reduce inference time.'
  project.drafts[0].blocks = [{ id: 'block', text }]
  const [result] = await search({ kind: 'draft' })
  expect(result).toMatchObject({ items: [{ snippet: text, matchCaution: 'no_keywords' }] })
})
