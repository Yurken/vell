import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { emptyWorkspace, currentProject, currentDraft, type Attachment } from '../../shared/model'
import { dimensions, pngSize } from './images'
import { collectFiles } from '../backup/inventory'
import { manifest, decodeManifest } from '../backup/shared'
import { pack, unpack } from '../backup/archive'
import { applyInsert, snapshot } from '../writing/shared'
import { createPaper } from '../workspace/shared'
import { digest } from './files'

const png = new Uint8Array(await readFile('src-tauri/icons/32x32.png'))
const file: Attachment = { name: '在轨.png', kind: 'png', id: await digest(png), size: png.length }
const session = () => {
  const w = emptyWorkspace(),
    p = currentProject(w),
    d = currentDraft(p)
  const run = {
    id: 'test',
    name: '实验记录',
    log: '',
    config: '',
    result: '',
    created: 28,
    attachments: [file],
  }
  p.runs.push(run)
  return { w, p, d, run }
}
it('对单图尺寸、帧、截断与校验字段进行检查', () => {
  expect(pngSize(png)).toEqual({ width: 32, height: 32 })
  expect(() => pngSize(png.slice(0, -1))).toThrow()
  expect(() => pngSize(Uint8Array.from([...png, 0]))).toThrow()
  const changed = png.slice()
  changed[41] ^= 4
  expect(() => pngSize(changed)).toThrow()
  new DataView(changed.buffer).setUint32(16, 8193)
  expect(() => dimensions(changed)).toThrow(/像素/)
  const jpeg = Uint8Array.of(255, 216, 255, 224, 0, 3, 0, 255, 192, 0, 8, 8, 0, 33, 0, 44, 3)
  expect(dimensions(jpeg)).toMatchObject({ format: 'jpeg', width: 44, height: 33 })
  expect(() => dimensions(jpeg.slice(0, 9))).toThrow()
})
it('实验与文献共用 PDF 只保存一份，原有项目保持 v1 格式', () => {
  const { w, p, run } = session()
  const id = 'b'.repeat(64)
  p.papers.push(createPaper(id, 'a.pdf', 342))
  run.attachments = [{ kind: 'pdf', size: 342, name: 'a.pdf', id }]
  expect(collectFiles(w.projects)).toEqual({ version: 2, files: [{ id, size: 342 }] })
  run.attachments = []
  expect(decodeManifest(manifest(w)).version).toBe(1)
})
it('实验图的活跃稿、保存版本和送审版独立持有原件，解除关联后恢复仍可用', async () => {
  const { w, p, d, run } = session()
  expect(applyInsert(p, { image: file, text: '图题', run }, d.blocks[0].id)).toBe(true)
  const frozen = structuredClone(d.blocks)
  snapshot(d, p)
  p.submissions.push({
    status: '已投稿',
    venue: '会议',
    draftId: d.id,
    deadline: '',
    id: 'sub',
    comments: [],
    snapshot: { id: 's', title: 'v', created: 1, blocks: frozen },
  })
  run.attachments = []
  expect(applyInsert(p, { image: file, text: '过期', run }, d.blocks[0].id)).toBe(false)
  expect(collectFiles(w.projects).files).toHaveLength(1)
  d.blocks = [{ text: '正文', id: 'new' }]
  delete d.lastInsert
  expect(collectFiles(w.projects).files).toHaveLength(1)
  d.versions = []
  const data = await pack(manifest(w), async () => png)
  const restored = await unpack(data)
  expect(restored.archive.projects[0].submissions[0].snapshot?.blocks[0].image).toEqual(file)
  expect(restored.pdfs.get(file.id)).toEqual(png)
  const bytes = new Uint8Array(await data.arrayBuffer())
  bytes[bytes.length - 10] ^= 4
  await expect(unpack(new Blob([bytes]))).rejects.toThrow()
  p.submissions = []
  expect(collectFiles(w.projects)).toEqual({ version: 1, files: [] })
})
it('拒绝不匹配的类型、声明版本、非法附件名、重复及隐藏引用', () => {
  const { w, run } = session()
  const archive = decodeManifest(manifest(w))
  expect(() => decodeManifest(JSON.stringify({ ...archive, version: 1 }))).toThrow()
  expect(() =>
    decodeManifest(JSON.stringify({ ...archive, files: [{ id: file.id, size: file.size }] })),
  ).toThrow()
  for (const bad of [
    [file, file],
    [{ ...file, size: 0 }],
    [{ ...file, name: '../a' }],
    [{ ...file, id: 'aa' }],
  ]) {
    run.attachments = bad
    expect(() => manifest(w)).toThrow()
  }
})
