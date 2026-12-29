import { expect, it } from 'vitest'
import { createProject, emptyWorkspace, newBlock, type Attachment } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { copies, decodeManifest, manifest } from './shared'
import { backupSubset, selectedProjects } from './selection'
import { pack, unpack, selectedBytes, token, type Bytes } from './archive'

async function fixture() {
  const store: Bytes = new Map()
  async function paper(name: string) {
    const body = '%PDF-1.7\n% ' + name + '\nstartxref\n9\n%%EOF'
    const id = await token(body)
    const bytes = new TextEncoder().encode(body)
    store.set(id, bytes)
    return createPaper(id, name + '.pdf', bytes.length)
  }
  const workspace = emptyWorkspace()
  const a = workspace.projects[0],
    b = createProject('第二个'),
    c = createProject('第三个')
  workspace.projects.push(b, c)
  const shared = await paper('shared'),
    onlyA = await paper('A'),
    onlyB = await paper('B')
  a.papers.push(shared, onlyA)
  a.assistantPaused = '未选项目对话'
  a.codeSnapshots = [
    { id: 'a', name: '未选快照', created: 1, files: [{ path: 'v.txt', text: 'A', sha256: 'a'.repeat(64) }] },
  ]
  b.codeSnapshots = [
    {
      id: 'b',
      name: '应保留快照',
      created: 1,
      files: [{ path: 'v.txt', text: 'B', sha256: 'b'.repeat(64) }],
    },
  ]
  b.removedPapers = [{ paper: shared, removed: 12, position: 0, topicIds: [] }]
  b.submissions.push({
    id: 'sub',
    venue: '期刊',
    status: '已投稿',
    draftId: b.draftId,
    deadline: '',
    comments: [],
    snapshot: { id: 'v', title: '送审', created: 2, blocks: structuredClone(b.drafts[0].blocks) },
    submittedPdf: { id: onlyB.id, size: onlyB.size, created: 2, origin: 'file' },
  })
  c.papers.push(shared)
  return { workspace, a, b, c, shared, onlyA, onlyB, store }
}

it('导出重新计算文件清单和版本，按项目顺序选择首项，未选项目的快照和对话均不输出', async () => {
  const { workspace, a, b, c, shared, onlyA, onlyB, store } = await fixture()
  const image: Attachment = { id: 'c'.repeat(64), kind: 'png', size: 12, name: '不应读取.png' }
  a.runs.push({ id: 'r', name: '运行', created: 2, config: '', result: '1', log: '', attachments: [image] })
  expect(decodeManifest(manifest(workspace)).version).toBe(2)
  const choice = selectedProjects(workspace, new Set([c.id, b.id]))
  expect(choice).toMatchObject({ active: b.id, indices: [1, 2] })
  const raw = manifest(choice)
  expect(raw).not.toMatch(/未选项目对话|未选快照|不应读取/)
  expect(raw).not.toContain(onlyA.id)
  expect(raw).toContain('应保留快照')
  const reads: string[] = []
  const blob = await pack(raw, async (id) => {
    reads.push(id)
    return store.get(id)!
  })
  const { archive } = await unpack(blob)
  expect(reads).toEqual([shared.id, onlyB.id])
  expect(archive.version).toBe(1)
  expect(archive.projects.map((p) => p.id)).toEqual([b.id, c.id])
  expect(archive.active).toBe(b.id)
  expect(selectedProjects(workspace, new Set([b.id, a.id])).active).toBe(a.id)
  expect(() => selectedProjects(workspace, new Set())).toThrow('至少选择')
  expect(() => selectedProjects(workspace, new Set([a.id, 'missing']))).toThrow('列表已变化')
})

it('恢复只挑选已核验的子集字节，保留共用原文，当前工作区同名项目和附件不影响结果', async () => {
  const { workspace, b, shared, onlyA, onlyB, store } = await fixture()
  const full = await unpack(await pack(manifest(workspace), async (id) => store.get(id)!))
  const base = emptyWorkspace()
  base.projects[0].name = b.name
  base.projects[0].papers.push(onlyA)
  const preview = copies(base, full.archive)
  const selected = backupSubset(preview, new Set([preview.projects[1].id]))
  expect(selected.indices).toEqual([1])
  expect(selected.projects[0].name).toBe(b.name + '（副本）')
  expect(selected.active).toBe(preview.projects[1].id)
  const bytes = selectedBytes(full.pdfs, selected.files)
  expect([...bytes.keys()]).toEqual([shared.id, onlyB.id])
  expect(bytes.get(shared.id)).toBe(full.pdfs.get(shared.id))
  expect(bytes.has(onlyA.id)).toBe(false)
  expect(selectedBytes(full.pdfs, []).size).toBe(0)
  expect(() => selectedBytes(full.pdfs, [{ id: onlyB.id, size: onlyB.size + 1 }])).toThrow('校验失败')
  full.pdfs.delete(onlyB.id)
  expect(() => selectedBytes(full.pdfs, selected.files)).toThrow('校验失败')
})

it('旧版本和送审稿插图可独立恢复，撤销记录不能借用未选项目的插图', () => {
  const w = emptyWorkspace(),
    a = w.projects[0],
    b = createProject('第二个')
  w.projects.push(b)
  const image: Attachment = { id: 'a'.repeat(64), kind: 'png', size: 42, name: '插图.png' }
  const block = { ...newBlock('图一'), image, figure: true, runId: 'r' }
  a.drafts[0].lastInsert = { id: 'old', text: '', after: 'x', replaced: block }
  b.drafts[0].versions.push({ id: 'v', title: '旧版', created: 1, blocks: [block] })
  b.submissions.push({
    id: 's',
    venue: '期刊',
    draftId: b.draftId,
    deadline: '',
    status: '已投稿',
    comments: [],
    snapshot: { id: 'sent', title: '送审', created: 2, blocks: [block] },
  })
  const preview = copies(emptyWorkspace(), decodeManifest(manifest(w)))
  expect(() => backupSubset(preview, new Set([preview.projects[0].id]))).toThrow('缺少插图')
  const selected = backupSubset(preview, new Set([preview.projects[1].id]))
  expect(selected.files).toEqual([{ id: image.id, kind: 'png', size: 42 }])
  expect(backupSubset(preview, new Set(preview.projects.map((p) => p.id))).files).toEqual(selected.files)
})
