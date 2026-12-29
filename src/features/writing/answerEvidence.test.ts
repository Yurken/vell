import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from 'vitest'
import {
  blockSources,
  createProject,
  currentDraft,
  newDraft,
  type Message,
  type Source,
} from '../../shared/model'
import { runEvidenceState } from '../assistant/runEvidence'
import { exportWord } from '../word/export'
import { createPaper } from '../workspace/shared'
import { checkAnswerEvidence, type AnswerEvidence } from './answerEvidence'
import { DraftHistory } from './history'
import { applyInsert, asMarkdown, makeSnapshot, references, type Insert } from './shared'
import { asBib, asTex } from './texWriter'

function setup() {
  const p = createProject('研究')
  const draft = currentDraft(p)
  const after = draft.blocks[0].id
  p.papers = [createPaper('a', '文献甲.pdf', 100), createPaper('b', '文献乙.pdf', 200)]
  const first: Source = { paperId: 'a', page: 2, quote: 'PRIVATE 原句甲' }
  const second = { ...first, quote: 'PRIVATE 同页原句' }
  const third = { paperId: 'b', page: 7, quote: 'PRIVATE 原句乙' }
  const web = {
    id: 'page',
    title: '网页材料',
    url: 'https://example.org',
    quote: 'PRIVATE 网页摘录',
    authors: '作者',
    year: '2025',
    doi: '',
    accessed: '2025-05-01',
  }
  p.runs = ['r1', 'r2'].map((id, i) => ({
    id,
    created: 123,
    name: 'PRIVATE 实验' + id,
    config: 'PRIVATE 配置',
    result: 'PRIVATE 结果 ' + (71 + i) + '%',
    log: 'PRIVATE 日志',
  }))
  const runs = p.runs.map((r) => ({ id: r.id, state: runEvidenceState(r), baseline: 'baseline-' + r.id }))
  const message: Message = {
    id: 'm',
    question: '核对',
    answer: '综合结果',
    materialSources: [first, second, third],
    webChoices: [web],
    runChoices: runs.map(({ id, baseline }) => ({ id, baseline })),
    proposal: {
      id: 'proposal',
      draftId: draft.id,
      baseline: '',
      target: after,
      text: '文稿建议',
      status: 'pending',
    },
  }
  p.messages.push(message)
  const input: AnswerEvidence = structuredClone({
    projectId: p.id,
    messageId: message.id,
    web,
    sources: [first, second, first, third],
    runs: [...runs, runs[0]],
  })
  const insert = { text: ' 已核对正文。 ', answerEvidence: input }
  return { p, draft, after, message, input, insert }
}

test('多源回答只生成一段，预览与落盘一致；保留同页不同锚点，引用按页去重，导出不夹带实验和引文内容', async () => {
  const { p, draft, after, message, insert, input } = setup()
  const preview = checkAnswerEvidence(p, draft, insert)?.selected
  expect(preview?.sources).toEqual(message.materialSources)
  expect(preview?.runs.map((r) => r.id)).toEqual(['r1', 'r2'])
  expect(JSON.stringify(preview)).not.toMatch(/日志|配置|baseline-/)
  expect(applyInsert(p, insert, after)).toBe(true)
  expect(draft.blocks).toHaveLength(1)
  const block = draft.blocks[0]
  expect(block.text).toBe('已核对正文。')
  expect(block.source).toBeUndefined()
  expect(blockSources(block)).toEqual(preview?.sources)
  expect(block.web).toEqual(preview?.web)
  expect(block.runIds).toEqual(['r1', 'r2'])
  expect(JSON.stringify(draft)).not.toMatch(/日志|配置|baseline-|PRIVATE 结果/)
  expect(makeSnapshot(draft, p).runs?.map((r) => r.id)).toEqual(['r1', 'r2'])
  input.sources[0].quote = '预览后来修改'
  message.webChoices![0].title = '会话后来修改'
  expect(blockSources(block)[0].quote).toBe('PRIVATE 原句甲')
  expect(block.web?.title).toBe('网页材料')
  expect(references(p, draft).map((r) => r.id)).toEqual(['page', 'a', 'b'])
  const md = asMarkdown(p, draft),
    tex = asTex(p, draft),
    bib = asBib(p, draft)
  expect(md.match(/文献甲，第 2 页/g)).toHaveLength(1)
  expect(tex.match(/\\cite/g)).toHaveLength(3)
  expect(bib.match(/@misc/g)).toHaveLength(3)
  const xml = strFromU8(unzipSync(await exportWord(p, draft))['word/document.xml'])
  expect(xml.match(/<w:hyperlink /g)).toHaveLength(3)
  for (const text of [md, tex, bib, xml]) {
    for (const label of ['网页材料', '文献甲', '文献乙']) expect(text).toContain(label)
    expect(text).not.toContain('PRIVATE')
  }
})

test('未选择时不自动关联；历史单来源和单条实验保留原展示方式', () => {
  const { p, draft, after, message, input, insert } = setup()
  const source = input.sources[0]
  message.source = source
  message.web = input.web
  delete message.materialSources
  delete message.webChoices
  input.web = undefined
  input.sources = []
  const run = input.runs[0]
  input.runs = []
  expect(applyInsert(p, insert, after)).toBe(true)
  const first = draft.blocks[0]
  expect(blockSources(first)).toEqual([])
  expect(first.web ?? first.runId ?? first.runIds).toBeUndefined()
  input.sources = [source]
  expect(applyInsert(p, insert, first.id)).toBe(true)
  expect(draft.blocks[1].source).toEqual(source)
  input.sources = []
  input.runs = [run]
  expect(applyInsert(p, insert, draft.blocks[1].id)).toBe(true)
  expect(draft.blocks[2].runId).toBe('r1')
  expect(draft.blocks[2].runIds).toBeUndefined()
})

type Scenario = ReturnType<typeof setup>
const changes: [string, (s: Scenario) => void][] = [
  [
    '切换项目',
    ({ input }) => {
      input.projectId = 'other'
    },
  ],
  [
    '删除会话',
    ({ p }) => {
      p.messages = []
    },
  ],
  [
    '消息未完成',
    ({ message }) => {
      message.busy = true
    },
  ],
  [
    '消息已中止',
    ({ message }) => {
      message.error = '取消'
    },
  ],
  [
    '替换选中网页的正文',
    ({ input }) => {
      input.web!.quote = '别处摘录'
    },
  ],
  [
    '替换网页地址',
    ({ input }) => {
      input.web!.url += '/other'
    },
  ],
  [
    '替换已选锚点',
    ({ input }) => {
      input.sources[0].quote = '另一处'
    },
  ],
  [
    '移除文献',
    ({ p }) => {
      p.papers.pop()
    },
  ],
  [
    '清除实验授权',
    ({ message }) => {
      delete message.runChoices
    },
  ],
  [
    '替换实验指纹',
    ({ input }) => {
      input.runs[0].baseline = 'another'
    },
  ],
  [
    '更改实验结果',
    ({ p }) => {
      p.runs[1].result = '75%'
    },
  ],
  [
    '更改实验条件',
    ({ p }) => {
      p.runs[1].config = '新配置'
    },
  ],
  [
    '删除实验',
    ({ p }) => {
      p.runs.pop()
    },
  ],
  [
    '实验已失败',
    ({ p }) => {
      p.runs[0].status = '失败'
    },
  ],
  [
    '文稿保留其他实验版本',
    ({ draft, p }) => {
      draft.frozenRuns = [{ ...p.runs[0], result: '历史值' }]
    },
  ],
  [
    '文稿保留其他论文版本',
    ({ draft, p }) => {
      draft.frozenPapers = [{ ...p.papers[0], year: '1999' }]
    },
  ],
  [
    '文稿保留其他网页版本',
    ({ draft, input }) => {
      draft.frozenPapers = [{ ...input.web!, title: '历史网页' }]
    },
  ],
]
test.each(changes)('%s，预览和确认均拒绝，保留提案与文稿', (_, change) => {
  const scenario = setup()
  const { p, draft, insert, after } = scenario
  const proposal = { ...insert, proposalId: 'proposal' }
  expect(checkAnswerEvidence(p, draft, proposal)?.selected).toBeDefined()
  change(scenario)
  const before = structuredClone(p)
  expect(checkAnswerEvidence(p, draft, proposal)?.issue).toBeTruthy()
  expect(applyInsert(p, proposal, after)).toBe(false)
  expect(p).toEqual(before)
})

test('不能混入常规插入的资料，也不能采纳其他消息的建议', () => {
  const { p, insert, after, input } = setup()
  p.messages.push({
    ...p.messages[0],
    id: 'other',
    proposal: { ...p.messages[0].proposal!, id: 'other-proposal' },
  })
  const before = structuredClone(p)
  for (const other of [
    { source: input.sources[0] },
    { items: [{ text: '其他段落' }] },
    { run: p.runs[0] },
    { proposalId: 'other-proposal' },
  ])
    expect(applyInsert(p, { ...insert, ...other }, after)).toBe(false)
  expect(p).toEqual(before)
})

test('改投另一稿件后按最新目标再次确认，单步撤销和重做同步整段来源与提案状态', () => {
  const { p, draft, insert } = setup()
  const target = newDraft('附录')
  p.drafts.push(target)
  const at = target.blocks[0].id
  const proposal: Insert = { ...insert, proposalId: 'proposal', draftId: target.id }
  expect(applyInsert(p, proposal, at)).toBe(false)
  proposal.reviewedText = ''
  target.blocks[0].text = '用户新写内容'
  expect(applyInsert(p, proposal, at)).toBe(false)
  proposal.reviewedText = target.blocks[0].text
  const before = structuredClone(p)
  expect(applyInsert(p, proposal, at)).toBe(true)
  const after = structuredClone(target.blocks)
  const history = new DraftHistory()
  history.track(before, p, before.drafts[1], target)
  expect(history.label(p)).toBe('撤销插入')
  expect(currentDraft(p)).toBe(target)
  history.travel(p, 'undo')
  expect(p.messages[0].proposal?.status).toBe('pending')
  expect(target.blocks).toEqual(before.drafts[1].blocks)
  history.travel(p, 'redo')
  expect(p.messages[0].proposal?.status).toBe('applied')
  expect(target.blocks).toEqual(after)
  expect(draft.blocks).toEqual(before.drafts[0].blocks)
  history.travel(p, 'undo')
  p.messages[0].proposal!.status = 'declined'
  history.travel(p, 'redo')
  expect(p.messages[0].proposal?.status).toBe('declined')
})
