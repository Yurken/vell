import { createHash } from 'node:crypto'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { database } from '../workspace/storage'
import { checkPackage } from './checkPackage'
import { exportProject } from './exportProject'
import { checksums } from './packageFormat'

const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const bytes = strToU8('%PDF-1.7\nsynthetic\n%%EOF')
function fixture() {
  const p = createProject('对照研究')
  const paper = createPaper(hash(bytes), '本地私有文件名.pdf', bytes.length)
  paper.title = '病例 (A)#1'
  const source = { paperId: paper.id, page: 3, quote: '原文片段' }
  paper.evidence = { result: source }
  p.papers = [paper]
  p.notes = [
    { id: 'n', text: '# 方法\n[[导论]] 与 [[待补]]', source, modified: 1 },
    { id: 'n2', text: '# 导论\n基准方法', modified: 1 },
  ]
  p.plans = [
    {
      id: 'plan',
      kind: '假设',
      date: '',
      done: false,
      versions: [{ text: '现有对照能复现', created: 1, sources: [{ kind: '支持', source }] }],
    },
  ]
  p.runs = [
    {
      id: 'r',
      name: '复现',
      config: 'lr=0.5',
      result: '0.91',
      log: '私有日志',
      created: 1,
      source,
      planId: 'plan',
      repository: '私有工作区',
      codeSnapshotId: '私有快照',
      attachments: [{ id: '1'.repeat(64), size: 12, name: '私有附件.png', kind: 'png' }],
    },
  ]
  p.drafts[0].title = '交付稿'
  p.drafts[0].blocks = [
    { id: 'b', text: '比较', extraSources: [source, source], runId: 'r', runIds: ['r'], noteId: 'n' },
    { id: 'b2', text: '32 例' },
    {
      id: 'b3',
      text: '缺少',
      runIds: ['unknown'],
      noteId: 'lost',
      source: { ...source, paperId: 'unknown' },
    },
    { id: 'b4', text: '矩阵', matrixCell: { paperId: paper.id, field: 'result' } },
  ]
  p.assistantDraft = '私有输入'
  p.sessionId = '私有会话'
  p.messages = [{ id: 'm', question: '私有提问', answer: '私有回答' }]
  return p
}

afterEach(() => {
  vi.restoreAllMocks()
})

it('资料包索引和文件名优先采用笔记标题，保留 Markdown 正文', async () => {
  const project = fixture()
  project.notes[0].title = '方法复核'
  project.notes[0].fileName = '本机文件名.md'
  const files = unzipSync(await exportProject(project, false))
  const index = strFromU8(files['README.md'])
  expect(index).toContain('[方法复核](./Notes/1-方法复核.md)')
  expect(index).not.toContain('本机文件名')
  expect(strFromU8(files['Notes/1-方法复核.md'])).toContain(project.notes[0].text)
})

it('资料包在笔记正文区分主张与假设，索引分别链接到 PDF 的两页', async () => {
  vi.spyOn(database, 'readPdf').mockResolvedValue(bytes)
  const p = fixture()
  p.notes[0].premises = [{ source: { paperId: p.papers[0].id, page: 1, quote: '有限维' }, scope: '本节' }]
  const files = unzipSync(await exportProject(p, true))
  const index = strFromU8(files['README.md'])
  expect(index).toMatch(/1-方法\.md\).*#page=3.*前提 1.*#page=1/)
  const md = strFromU8(files['Notes/1-方法.md'])
  expect(md).toMatch(/主张原文.*第 3 页\n\n> 原文片段\n\n.*前提 1.*第 1 页\n\n> 有限维/)
  expect(md).toContain('适用范围（笔记） · 本节')
})

it('用相对路径把文献页码、笔记、计划、实验和稿件连起来，列出未绑定出处', async () => {
  const read = vi.spyOn(database, 'readPdf').mockResolvedValue(bytes)
  const p = fixture()
  const zip = await exportProject(p, false)
  expect(read).not.toHaveBeenCalled()
  const files = unzipSync(zip)
  const text = strFromU8(files['README.md'])
  expect(text).toContain('本包未附 PDF 原件')
  expect(text).not.toContain('./Papers/')
  expect(text).toContain('[笔记 2](./Notes/2-导论.md)')
  expect(text).toContain('支持 文献 1，第 3 页')
  expect(text).toContain('结果 · 文献 1，第 3 页')
  expect(text).toContain('第 4 段 · 对照表 · 文献 1 · 结果')
  expect(text).toContain('复现 · 计划 1 · 文献 1，第 3 页')
  expect(text).toContain('[逐段出处](./Drafts/1-交付稿-出处.json)')
  expect(text).toContain('第 1 段 · 文献 1，第 3 页 · [笔记 1](./Notes/1-方法.md) · 实验 1\n')
  expect(text).toContain('未确定笔记链接「待补」')
  expect(text).toContain('第 2 段 · 含数字，未关联出处')
  for (const missing of ['缺少原文', '缺少关联实验', '缺少关联笔记'])
    expect(text).toContain('第 3 段 · ' + missing)
  expect(
    Object.values(files)
      .map((x) => strFromU8(x))
      .join(''),
  ).not.toContain('私有')
  const report = await checkPackage(new Blob([Uint8Array.from(zip)]))
  expect(report.files.every((x) => x.status === '一致')).toBe(true)
})

it('附带选中的 PDF，逐项与标准 SHA256SUMS 独立比对，每个索引链接都指向包内文件', async () => {
  const read = vi.spyOn(database, 'readPdf').mockResolvedValue(bytes)
  const p = fixture()
  p.name = '![图](https://untrusted.invalid/图)\n<script>标题</script>'
  p.drafts[0].title = '甲'.repeat(63) + '📄'
  const zip = await exportProject(p, true)
  expect(read).toHaveBeenCalledOnce()
  const files = unzipSync(zip)
  const index = strFromU8(files['README.md'])
  expect(index).toContain('./Papers/1-病例%20%28A%29%231.pdf#page=3')
  expect(index).not.toMatch(/!\[|https:|<script>/)
  expect(files[JSON.parse(strFromU8(files['文献.json']))[0].file]).toEqual(bytes)
  for (const link of index.matchAll(/\]\(\.\/([^#)]+)(?:#page=\d+)?\)/g)) {
    expect(files).toHaveProperty([decodeURIComponent(link[1])])
  }
  const entries = Object.entries(files).filter(([name]) => name !== checksums)
  const lines = entries.map(([name, part]) => hash(part) + '  ' + name + '\n').join('')
  expect(strFromU8(files[checksums])).toBe(lines)
  const report = await checkPackage(new Blob([Uint8Array.from(zip)]))
  expect(report.fingerprint).toBe(hash(files[checksums]))
  expect(report.files).toHaveLength(entries.length)
  expect(report.files.every((x) => x.status === '一致')).toBe(true)
})

it('原文大小或摘要有变时中止导出', async () => {
  const read = vi.spyOn(database, 'readPdf')
  read.mockResolvedValueOnce(bytes.slice(1))
  await expect(exportProject(fixture(), true)).rejects.toThrow(/大小/)
  read.mockResolvedValueOnce(bytes.slice().reverse())
  await expect(exportProject(fixture(), true)).rejects.toThrow(/不一致/)
})
