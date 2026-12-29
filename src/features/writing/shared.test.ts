import { describe, it, expect } from 'vitest'
import { createProject, currentDraft, newDraft, type Message } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { applyInsert, asMarkdown, undo, snapshot, restoreDraft, makeSnapshot } from './shared'
import { asBib, asTex } from './texWriter'

function scenario() {
  const p = createProject('研究')
  const d = currentDraft(p)
  const first = d.blocks[0]
  first.text = '基线版本'
  const proposal: NonNullable<Message['proposal']> = {
    id: 'a',
    status: 'pending',
    text: '下一段',
    draftId: d.id,
    target: first.id,
    baseline: first.text,
  }
  p.messages.push({ id: 'm', question: '草拟', answer: '', proposal })
  const item = { ...proposal, proposalId: proposal.id }
  return { p, d, first, proposal, item }
}
describe('文稿与出处', () => {
  it('流式传输未完成、取消或出错的提案不可插入，仍保留原回答', () => {
    for (const status of [{ busy: true }, { error: '任务已停止' }, { error: '连接中断' }]) {
      const { p, item, first } = scenario()
      Object.assign(p.messages[0], status)
      const saved = structuredClone(p)
      expect(applyInsert(p, item, first.id)).toBe(false)
      expect(p).toEqual(saved)
    }
  })
  it('拒绝后即使重新触发确认也不会修改稿件或切换活动文稿', () => {
    const { p, proposal, item, first } = scenario()
    const next = newDraft()
    p.drafts.push(next)
    p.draftId = next.id
    proposal.status = 'declined'
    const before = structuredClone(p)
    expect(applyInsert(p, item, first.id)).toBe(false)
    expect(p).toEqual(before)
  })
  it('再次改动后之前的核对失效，接纳仅生效一次', () => {
    const { p, d, first, item } = scenario()
    first.text = '新基线'
    expect(applyInsert(p, item, first.id)).toBe(false)
    const reviewed = { ...item, reviewedText: first.text }
    first.text = '又更新了'
    expect(applyInsert(p, reviewed, first.id)).toBe(false)
    reviewed.reviewedText = first.text
    expect(applyInsert(p, reviewed, first.id)).toBe(true)
    expect(applyInsert(p, reviewed, first.id)).toBe(false)
    expect(d.blocks.map((b) => b.text)).toEqual(['又更新了', '下一段'])
    undo(d)
    expect(d.blocks).toEqual([first])
    expect(applyInsert(p, reviewed, first.id)).toBe(false)
  })
  it('插入后修改正文，撤销不丢失手工修改，存档保留插入时版本', () => {
    const { p, d, first, item } = scenario()
    applyInsert(p, item, first.id)
    snapshot(d)
    d.blocks[1].text = '手动校正'
    undo(d)
    expect(d.blocks[1].text).toBe('手动校正')
    expect(d.versions[0].blocks[1].text).toBe('下一段')
  })
  it('引用不存在或目标段落已删除时不修改项目', () => {
    const { p, first, item } = scenario()
    const before = structuredClone(p)
    expect(applyInsert(p, { ...item, source: { paperId: 'x', page: 1, quote: '' } }, first.id)).toBe(false)
    expect(applyInsert(p, item, 'removed')).toBe(false)
    expect(p).toEqual(before)
  })
  it('空白占位不生成冗余段落，撤销时原位置可复用', () => {
    const p = createProject('写作'),
      d = currentDraft(p)
    const first = d.blocks[0]
    expect(applyInsert(p, { text: '原文' }, first.id)).toBe(true)
    expect(d.blocks.map((b) => b.text)).toEqual(['原文'])
    undo(d)
    expect(d.blocks).toEqual([first])
    expect(d.cursor?.blockId).toBe(first.id)
  })
  it('恢复的文稿和二次送审仍然沿用旧书目，便签不进入送审稿', () => {
    const { p, d, first } = scenario()
    const paper = createPaper('foo', '早期稿.pdf', 22)
    p.papers.push(paper)
    first.source = { paperId: 'foo', page: 3, quote: '示例' }
    d.memo = '内部资料'
    snapshot(d, p)
    paper.title = '重命名'
    d.memo = ''
    const restored = restoreDraft(d.versions[0])
    expect(restored.memo).toBe('内部资料')
    expect(asBib(p, restored)).toContain('早期稿')
    expect(asMarkdown(p, restored)).toContain('[早期稿，第 3 页]')
    expect(asTex(p, d)).toContain('重命名')
    const copy = makeSnapshot(restored, p)
    expect(copy.papers?.[0].title).toBe('早期稿')
    expect(copy).not.toHaveProperty('memo')
  })
  it('书目按原文去重，保留页码并转义外部文本', () => {
    const { p, first, d } = scenario()
    const f = createPaper('abcd', 'A & B_1.pdf', 42)
    f.authors = 'Li & Wu'
    p.papers.push(f)
    for (const page of [5, 7]) {
      expect(
        applyInsert(p, { text: '提升 5% #1', source: { paperId: f.id, page, quote: '结论' } }, first.id),
      ).toBe(true)
    }
    const tex = asTex(p, d)
    expect(tex).toContain('提升 5\\% \\#1')
    expect(tex).toContain('\\cite[p.~7]{refabcd}')
    expect(tex).toContain('\\cite[p.~5]{refabcd}')
    expect(tex.match(/\\bibitem/g)).toHaveLength(1)
    expect(asBib(p, d).match(/@misc/g)).toHaveLength(1)
    expect(asBib(p, d)).toContain('A \\& B\\_1')
    expect(asMarkdown(p, d)).toContain('[A & B_1，第 7 页]')
  })
})
