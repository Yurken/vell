import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createProject, currentDraft, newBlock, type Block } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { changes } from './changes'
import { replaceCitations } from './citationEdit'
import { DraftHistory } from './history'
import { ExistingRuns } from './RunCitationPicker'
import { noRunChanges, runChoice } from './runCitations'
import { makeSnapshot } from './shared'

const image = { kind: 'png' as const, id: 'a'.repeat(64), name: '图.png', size: 50 }
const source = { paperId: 'b'.repeat(64), page: 2, quote: '', rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }
function fixture() {
  const p = createProject('文稿')
  const d = currentDraft(p)
  const b: Block = { ...newBlock('图注'), embedded: true, figure: true, image: structuredClone(image) }
  d.blocks = [b]
  return { p, d, b, encode: () => manifest({ active: p.id, projects: [p] }) }
}

it('清单只允许明确标记且结构有效的嵌入图，旧实验图片仍需有归属且不得混入主选区', () => {
  const { b, encode } = fixture()
  const valid = structuredClone(b)
  expect(decodeManifest(encode()).projects[0].drafts[0].blocks[0]).toEqual(valid)
  for (const patch of [
    { embedded: false },
    { embedded: 'true' },
    { embedded: 1 },
    { embedded: undefined },
    { image: undefined },
    { image: { ...image, kind: 'pdf' } },
    { image: { ...image, size: 0 } },
    { figure: false },
    { section: true },
    { runId: '' },
    { source: { ...source, page: 0 } },
    { source: { ...source, paperId: 'missing' } },
    { source: { ...source, rect: undefined } },
    { source: { ...source, textRegion: true } },
    { source: { ...source, rect: { ...source.rect, x: 0.98 } } },
    { web: { id: 'w', year: '', authors: '', title: '资料', url: '', accessed: '', doi: '', quote: '' } },
    { embedded: undefined, source, runId: 'r' },
  ]) {
    const { b, encode } = fixture()
    Object.assign(b, patch)
    expect(encode).toThrow()
  }
  delete b.embedded
  b.runId = 'r'
  expect(decodeManifest(encode()).projects[0].drafts[0].blocks[0]).toEqual(b)
})

it.each(['图注', ''])('图题为「%s」时可增删实验，编辑、回退与重做不依赖原图附件', (text) => {
  const { p, d, b } = fixture()
  b.text = text
  p.runs = ['a', 'b'].map((id) => ({
    id,
    name: '实验' + id,
    config: '',
    result: '结果' + id,
    created: 1,
    log: '',
  }))
  const [first, second] = p.runs.map(runChoice)
  expect(replaceCitations(p, d, b, [], { add: [first], remove: [] })).toBe(true)
  expect(b.runId).toBe(first.id)
  const before = structuredClone(p)
  const html = renderToStaticMarkup(
    <ExistingRuns project={p} block={b} changes={noRunChanges()} change={() => {}} />,
  )
  expect(html).toContain('移除实验引用 · 实验a')
  expect(html).not.toContain('图片来源')
  expect(replaceCitations(p, d, b, [], { add: [second], remove: [] })).toBe(true)
  expect(b.runId).toBeUndefined()
  expect(b.runIds).toEqual([first.id, second.id])
  expect(replaceCitations(p, d, b, [], { add: [], remove: [first.id, second.id] })).toBe(true)
  expect(b).toMatchObject({ image, embedded: true })
  expect(b.runId).toBeUndefined()
  expect(b.runIds).toBeUndefined()
  const history = new DraftHistory()
  history.track(before, p, currentDraft(before), d)
  const copy = structuredClone(p)
  expect(history.travel(copy, 'undo')).toBeDefined()
  expect(currentDraft(copy).blocks[0]).toMatchObject({ image, embedded: true, runId: first.id })
  expect(history.travel(copy, 'redo')).toBeDefined()
  expect(currentDraft(copy).blocks[0]).toEqual(b)
  copy.runs[0].result = '已改变'
  expect(history.can(copy, 'undo')).toBe(false)
})

it('冻结结果即使不含实验附件也能保存再读并移除关联，原图片和位置保留', () => {
  const { p, d, b, encode } = fixture()
  b.source = source
  b.runId = 'r'
  d.frozenRuns = [{ id: 'r', name: '冻结实验', result: '完成' }]
  const back = decodeManifest(encode()).projects[0]
  const draft = currentDraft(back)
  const block = draft.blocks[0]
  expect(block).toEqual(b)
  expect(draft.frozenRuns).toEqual(d.frozenRuns)
  expect(replaceCitations(back, draft, block, [], { add: [], remove: ['r'] })).toBe(true)
  expect(block).toMatchObject({ image, source, embedded: true })
  expect(block.runId).toBeUndefined()
  delete b.source
  const snapshot = makeSnapshot(d, p)
  delete b.embedded
  const diff = changes(snapshot, p, d)
  expect(diff[0].before).toContain('嵌入插图')
  expect(diff[0].after).toContain('实验插图')
})
