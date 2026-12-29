// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createProject, type Submission } from '../../shared/model'
import { downloadText } from '../../shared/files'
import { downloadPackage } from '../tools/packages'
import { readWord } from '../word/read'
import { exportResponseWord } from '../word/response'
import { responseLetter, responsePreview, responseText } from './reviewState'
import { ResponseDialog } from './ResponseDialog'
import { saveResponse } from './useResponseExport'

vi.mock('../../shared/files', () => ({ downloadText: vi.fn() }))
vi.mock('../tools/packages', () => ({ downloadPackage: vi.fn() }))
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function data() {
  const p = createProject('私人项目')
  const block = p.drafts[0].blocks[0]
  block.text = '选定段落'
  block.source = { paperId: '私人文献', page: 2, quote: '私人摘录' }
  p.runs.push({
    id: 'r',
    name: '私人实验',
    result: '私人测量',
    log: '私人日志',
    config: '私人参数',
    created: 0,
  })
  const entry: Submission = {
    id: 'submission',
    draftId: p.draftId,
    venue: '质量与评测 A & B',
    round: 4,
    status: '返修',
    deadline: '',
    historicalReviews: [
      {
        number: 1,
        decisions: [],
        comments: [
          { id: 'source', reviewer: '私人审稿人', text: '私人旧意见', reply: '私人历史回复', resolved: true },
        ],
      },
    ],
    comments: [
      { id: 'a', text: '私人未处理意见', reply: '私人草稿', resolved: false },
      {
        id: 'b',
        text: '  请解释 x < y。  ',
        reply: '已补充\t数据。\n下一行。',
        resolved: true,
        blockId: block.id,
        runId: 'r',
        historicalCommentId: 'source',
      },
      { id: 'c', text: '私人空回复', reply: '  ', resolved: true },
    ],
  }
  p.submissions.push(entry)
  return { p, entry, block }
}

it('Word 是可编辑的独立标题和正文，编号、段落与 Markdown 同源，包内不含额外资料', () => {
  const { p, entry } = data()
  const preview = responsePreview(entry, false, p)
  expect(preview.ready).toBe(1)
  expect(preview.pending.map((c) => c.number)).toEqual([1, 3])
  expect(preview.name).toBe('质量与评测 A & B-第4轮-回复-部分')
  const bytes = exportResponseWord(preview.content)
  const parts = unzipSync(bytes)
  const xml = Object.values(parts)
    .map((value) => strFromU8(value))
    .join('\n')
  expect(xml).not.toMatch(/私人|选定段落|TargetMode="External"|w:hyperlink|w:drawing/)
  const read = readWord(bytes)
  expect(read.title).toBe('质量与评测 A & B · 第 4 轮审稿回复')
  expect(read.blocks).toEqual([
    { text: '意见 2', section: true },
    { text: '请解释 x < y。' },
    { text: '回复', section: true },
    { text: '已补充\t数据。\n下一行。' },
  ])
  expect(responseText(preview.content, false)).toBe(
    [read.title, ...read.blocks.map((b) => b.text)].join('\n\n') + '\n',
  )
  expect(responseLetter(entry, false, p)).toBe(
    '# 质量与评测 A & B · 第 4 轮审稿回复\n\n## 意见 2\n\n请解释 x < y。\n\n### 回复\n\n已补充\t数据。\n下一行。\n',
  )
})

it('只取勾选的关联段落，归档缺失时也不回退到当前文稿', () => {
  const { p, entry, block } = data()
  const fresh = responsePreview(entry, true, p)
  expect(responseText(fresh.content)).toContain(block.text)
  entry.comments[1].reviewed = { paragraph: '归档文字', run: { name: '私人实验', result: '私人测量' } }
  p.submissions.push({ ...entry, previousId: entry.id, id: 'next', round: 5, comments: [] })
  const frozen = responsePreview(entry, true, p)
  expect(frozen.key).not.toBe(fresh.key)
  const content = readWord(exportResponseWord(frozen.content)).blocks.map((b) => b.text)
  expect(content.at(-1)).toBe('归档文字')
  expect(content.join('\n')).not.toMatch(/选定段落|私人/)
  expect(responseLetter(entry, false, p)).not.toContain('归档文字')
  delete entry.comments[1].reviewed
  const missing = responsePreview(entry, true, p)
  expect(missing.missing).toEqual([2])
  expect(responseText(missing.content)).not.toContain(block.text)
})

it('未确认部分导出、没有可用回复、生成期间预览失效时均不下载', async () => {
  const { p, entry } = data()
  const preview = responsePreview(entry, true, p)
  for (const format of ['md', 'docx'] as const) {
    expect(await saveResponse(preview, format, false, () => true)).toBe(false)
    expect(await saveResponse(preview, format, true, () => false)).toBe(false)
  }
  let valid = true
  const saving = saveResponse(preview, 'docx', true, () => valid)
  valid = false
  expect(await saving).toBe(false)
  entry.comments[1].resolved = false
  expect(await saveResponse(responsePreview(entry, true, p), 'docx', true, () => true)).toBe(false)
  expect(downloadText).not.toHaveBeenCalled()
  expect(downloadPackage).not.toHaveBeenCalled()
})

it('长刊名保留轮次和部分标记，桌面导出仅接收已确认的内容与保存参数', async () => {
  const { p, entry } = data()
  entry.venue = '评估'.repeat(100)
  const preview = responsePreview(entry, false, p)
  expect(preview.name.length).toBeLessThanOrEqual(60)
  expect(preview.name).toMatch(/第4轮-回复-部分$/)
  expect(await saveResponse(preview, 'md', true, () => true)).toBe(true)
  expect(downloadText).toHaveBeenCalledWith(
    preview.name + '.md',
    responseText(preview.content),
    'text/markdown',
  )
  expect(await saveResponse(preview, 'docx', true, () => true)).toBe(true)
  expect(downloadPackage).toHaveBeenCalledWith('docx', expect.any(Uint8Array), preview.name, {
    round: 4,
    partial: true,
  })
})

it('回复内容变化会撤回部分导出许可，核对后可重试失败的导出', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const { p, entry } = data()
  const render = () =>
    act(async () =>
      root.render(<ResponseDialog project={p} entry={entry} inspect={vi.fn()} onClose={vi.fn()} />),
    )
  const button = (name: string) =>
    Array.from(host.querySelectorAll('button')).find((b) => b.textContent === name)!
  const partial = () => host.querySelectorAll('input')[1]
  try {
    await render()
    await act(async () => partial().click())
    expect(button('导出回复信').disabled).toBe(false)
    entry.comments[1].reply = '手工修订'
    await render()
    expect(button('导出回复信').disabled).toBe(true)
    expect(partial().checked).toBe(false)
    await act(async () => button('已核对更新').click())
    expect(button('导出回复信').disabled).toBe(true)
    await act(async () => partial().click())
    vi.mocked(downloadText).mockRejectedValueOnce(Error('内部路径'))
    await act(async () => button('导出回复信').click())
    expect(host.querySelector('[role=alert]')?.textContent).toContain('导出失败')
    expect(host.textContent).not.toContain('内部路径')
    await act(async () => button('导出回复信').click())
    expect(host.querySelector('[role=alert]')).toBeNull()
    expect(downloadText).toHaveBeenCalledTimes(2)
    expect(vi.mocked(downloadText).mock.calls[1][1]).toContain('手工修订')
  } finally {
    await act(async () => root.unmount())
  }
})
