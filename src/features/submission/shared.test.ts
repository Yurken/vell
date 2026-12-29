import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createProject, type Snapshot } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { SubmittedCopy } from './SubmissionDialogs'
import { replyAddress } from './replyOrigin'
import {
  beginSupplement,
  confirmSupplement,
  previewSupplement,
  selectSupplement,
  supplementStatus,
} from './supplement'
import {
  appendResult,
  reviewRows,
  saveSubmittedCopy,
  submittedContent,
  submittedMarkdown,
  updateComment,
} from './shared'

function setup() {
  const p = createProject('p')
  p.runs.push({ id: 'r', name: 'A', config: '', log: '', result: 'acc=82%', created: 2 })
  p.submissions.push({
    id: 's',
    draftId: p.draftId,
    status: '返修',
    venue: 'sample',
    deadline: '',
    comments: [
      { id: 'a', text: '方法', reply: '已更新', resolved: true },
      { id: 'b', text: '补充实验', reply: '已完成。', resolved: false },
    ],
  })
  p.review = { submissionId: 's', commentId: 'b', filter: 'pending' }
  return p
}

describe('送审版本与审稿意见', () => {
  it('只保存一次送审正文和出处，后续修改不影响原稿', () => {
    const p = setup(),
      s = p.submissions[0],
      d = p.drafts[0]
    expect(saveSubmittedCopy(s, d, p)).toBe(false)
    d.blocks[0].text = '初稿'
    d.blocks[0].source = { paperId: 'paper', page: 7, quote: '样例' }
    expect(saveSubmittedCopy(s, d, p)).toBe(true)
    d.blocks[0].text = '二稿'
    d.blocks[0].source.page = 8
    expect(saveSubmittedCopy(s, d, p)).toBe(false)
    expect(s.snapshot?.blocks[0]).toMatchObject({ text: '初稿', source: { page: 7 } })
  })
  it('只冻结引用过的文献与实验，改名、修订或删除后仍显示并导出原始记录', () => {
    const p = setup(),
      s = p.submissions[0],
      d = p.drafts[0]
    const ref = { id: 'f', title: '原论文', authors: 'Lin', year: '2024', doi: '10.1000/demo' }
    p.papers.push({ ...createPaper('f', '原文件.pdf', 42), ...ref }, createPaper('g', '其他.pdf', 22))
    p.runs[0].log = '不要复制日志'
    p.runs.push({ ...p.runs[0], id: 'u', name: '未引用组' })
    const source = { paperId: 'f', page: 7, quote: '原文摘录' }
    d.blocks = [
      { id: 'b', text: '正文', source, runId: 'r' },
      { id: 'c', text: '重复引用', source, runId: 'r' },
    ]
    expect(saveSubmittedCopy(s, d, p)).toBe(true)
    Object.assign(p.papers[0], { title: '改名', authors: 'Wu', year: '2026', doi: '' })
    Object.assign(p.runs[0], { name: '修订组', result: 'acc=95%' })
    const saved: Snapshot = JSON.parse(JSON.stringify(s.snapshot))
    expect(saved.papers).toEqual([ref])
    expect(saved.runs).toEqual([{ id: 'r', name: 'A', result: 'acc=82%' }])
    const render = () =>
      renderToStaticMarkup(
        createElement(SubmittedCopy, {
          project: p,
          copy: saved,
          entry: s,
          edit: () => {},
          locked: true,
          openSource: () => {},
          onClose: () => {},
        }),
      )
    const html = render()
    expect(html).toContain('class="cite"')
    expect(html).toContain('原论文')
    expect(html).toContain('实验 · A')
    expect(html).not.toMatch(/改名|修订组|95%/)
    p.papers = []
    p.runs = []
    expect(render()).toContain('原论文')
    expect(render()).not.toContain('class="cite"')
    expect(submittedContent(saved).paragraphs[0]).toMatchObject({
      paper: ref,
      run: { name: 'A', result: 'acc=82%' },
    })
    const md = submittedMarkdown(saved)
    expect(md).toContain('原论文，第 7 页')
    expect(md).toContain('Lin. 原论文. 2024. DOI 10.1000/demo')
    expect(md).toContain('实验 · A')
    expect(md).toContain('acc=82%')
    expect(md).not.toContain('修订组')
  })
  it('旧送审稿没有冻结元数据时保留正文与原文锚点', () => {
    const source = { paperId: 'paper', page: 7, quote: '原句' }
    const copy: Snapshot = {
      id: 's',
      created: 0,
      title: '旧副本',
      blocks: [{ id: 'b', text: '原正文', source, runId: 'r' }],
    }
    const { paragraphs, references } = submittedContent(copy)
    expect(paragraphs[0]).toMatchObject({ block: { source }, paper: undefined, run: undefined })
    expect(references).toEqual([])
    expect(submittedMarkdown(copy)).toContain('原正文 [原文，第 7 页]')
  })
  it('按原编号筛选，编辑不让旧的确认状态保留', () => {
    const p = setup(),
      s = p.submissions[0]
    expect(
      reviewRows(s, { submissionId: s.id, filter: 'pending', query: '补充' }).map((row) => row.number),
    ).toEqual([2])
    const c = s.comments[0]
    updateComment(c, { reply: '新回复' })
    expect(c.resolved).toBe(false)
    updateComment(c, { resolved: true })
    expect(c.resolved).toBe(true)
    updateComment(c, { reply: ' ' })
    updateComment(c, { resolved: true })
    expect(c.resolved).toBe(false)
  })
  it('关联后保留手写回复，不重复插入，不写入其他意见或已确认回复', () => {
    const p = setup(),
      c = p.submissions[0].comments[1]
    expect(beginSupplement(p, replyAddress(p.submissions[0], c))).toBe('ready')
    expect(supplementStatus(p)?.target?.number).toBe(2)
    const task = p.supplement!
    expect(selectSupplement(p, 'other', 'r')).toBe(false)
    expect(selectSupplement(p, task.id, 'missing')).toBe(false)
    expect(selectSupplement(p, task.id, 'r')).toBe(true)
    const preview = previewSupplement(p)!
    expect(confirmSupplement(p, preview.key)).toBe(true)
    expect(c.runId).toBe('r')
    expect(c.reply).toBe('已完成。\n\n「A」\nacc=82%')
    expect(appendResult(c.reply, p.runs[0])).toBe(c.reply)
    updateComment(c, { resolved: true })
    expect(beginSupplement(p, replyAddress(p.submissions[0], c))).toBe('unavailable')
    expect(confirmSupplement(p, preview.key)).toBe(false)
  })
})
