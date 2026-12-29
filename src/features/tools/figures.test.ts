import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { createProject, newBlock, type Attachment } from '../../shared/model'
import * as files from '../attachments/files'
import { pack, unpack } from '../backup/archive'
import { manifest } from '../backup/shared'
import { submittedMarkdown } from '../submission/citations'
import { exportWord } from '../word/export'
import { createPaper } from '../workspace/shared'
import { database } from '../workspace/storage'
import { changes } from '../writing/changes'
import { draftFigures, inlineFigures } from '../writing/figures'
import { asMarkdown, makeSnapshot, restoreDraft } from '../writing/shared'
import { asTex } from '../writing/texWriter'
import { compileManuscript } from '../writing/useCompile'
import { exportDraft, exportProject } from './exportProject'
import { outline, slides } from './slides'

const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGM08UhmgAEmBiQAABUHAONmK6DvAAAAAElFTkSuQmCC'
const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
const data = 'data:image/png;base64,' + png

// Node has no FileReader. Keep the actual hash, image checks and PNG extraction.
beforeEach(() => {
  vi.stubGlobal(
    'FileReader',
    class {
      result = ''
      onload?: () => void
      async readAsDataURL(blob: Blob) {
        this.result =
          'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64')
        this.onload?.()
      }
    },
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function setup() {
  const image: Attachment = {
    id: await files.digest(bytes),
    size: bytes.length,
    name: 'private-chart.png',
    kind: 'png',
  }
  const read = vi.spyOn(database, 'readPdf').mockImplementation(async (id) => {
    if (id !== image.id) throw Error('读取了未插入的附件或文献')
    return bytes
  })
  const p = createProject('研究'),
    d = p.drafts[0]
  p.runs = [
    {
      id: 'r',
      name: '基线对照',
      config: '',
      log: 'private-log',
      result: '准确率 95%',
      created: 0,
      attachments: [
        image,
        { ...image, name: 'never-included.pdf', id: 'private-unused', kind: 'pdf' },
        { ...image, name: 'another.png', id: 'not-this-image' },
      ],
    },
  ]
  p.papers = [createPaper('paper', '依据.pdf', 1)]
  d.title = '分析'
  const block = {
    ...newBlock('图一 误差分布'),
    figure: true,
    runId: 'r',
    image: structuredClone(image),
    extraSources: [{ paperId: 'paper', page: 3, quote: 'private-quote', rect: { x: 0, y: 0, w: 1, h: 1 } }],
  }
  d.blocks = [newBlock('研究设计', true), block, newBlock('下一段')]
  return { p, d, block, read, image }
}
describe('文稿副本中的嵌入插图', () => {
  it('没有实验和 PDF 时仍能从副本恢复嵌入图，保留页码引用，Word 和排版只读取已打包的 PNG', async () => {
    const { p, d, image, read } = await setup()
    const id = 'f'.repeat(64)
    p.papers = []
    p.runs = []
    d.frozenPapers = [{ id, title: '冻结的期刊文章', authors: '作者', year: '2024', doi: '' }]
    const source = { paperId: id, page: 3, quote: '', rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }
    const file = { ...image, name: '插图-1.png' }
    d.blocks = [
      { ...newBlock('图一'), figure: true, embedded: true, image: file, source },
      { ...newBlock('图二'), figure: true, embedded: true, image: file },
    ]
    const raw = manifest({ active: p.id, projects: [p] })
    const { archive, pdfs } = await unpack(await pack(raw, database.readPdf))
    expect(archive.files).toEqual([{ id: file.id, kind: 'png', size: file.size }])
    expect(pdfs.get(file.id)).toEqual(bytes)
    const restored = archive.projects[0]
    const copy = restoreDraft(makeSnapshot(restored.drafts[0], restored))
    expect(copy.blocks[0]).toMatchObject({ source, embedded: true, image: file })
    const inline = await inlineFigures(copy)
    expect(inline.get(0)).toBe(data)
    expect(inline.get(1)).toBe(data)
    expect(asMarkdown(restored, copy, inline)).toContain('[冻结的期刊文章，第 3 页]')
    const doc = unzipSync(await exportWord(restored, copy))
    expect(doc['word/media/figure1.png']).toEqual(bytes)
    const xml = strFromU8(doc['word/document.xml'])
    expect(xml).toContain('冻结的期刊文章')
    expect(xml).toContain('第 3 页')
    expect(xml).not.toContain('private-')
    const compiled = await compileManuscript(restored, copy)
    expect(compiled.blocks[0]).toMatchObject({ figure: png, cite: { number: 1, page: 3 } })
    expect(read.mock.calls.every(([key]) => key === file.id)).toBe(true)
  })

  it('嵌入图损坏时不改用 PDF 重新裁图，不把错误归因于实验', async () => {
    const { p, d, image, read, block } = await setup()
    d.blocks = [{ ...newBlock('图题'), figure: true, embedded: true, image, source: block.extraSources[0] }]
    read.mockResolvedValue(new Uint8Array(bytes.length))
    await expect(exportWord(p, d)).rejects.toThrow('嵌入插图不可用')
    await expect(draftFigures(d)).rejects.toThrow('嵌入插图不可用')
    expect(read.mock.calls.every(([key]) => key === image.id)).toBe(true)
    d.blocks[0].source!.textRegion = true
    await expect(exportWord(p, d)).rejects.toThrow('嵌入插图信息无效')
    await expect(draftFigures(d)).rejects.toThrow('嵌入插图信息无效')
  })
})

describe('实验插图贯通文稿和导出', () => {
  it('按冻结的插图内容读取，不用附加引用作图；正文、排版和送审副本保留图题与页码', async () => {
    const { p, d, block, image, read } = await setup()
    const snapshot = makeSnapshot(d, p)
    block.image.id = 'changed'
    p.runs[0].attachments = []
    const diff = changes(snapshot, p, d)
    expect(diff).toHaveLength(1)
    expect(diff[0].before).toContain(image.id.slice(0, 12))
    expect(diff[0].after).toContain('changed')
    p.runs = []
    const restored = restoreDraft(snapshot)
    const figures = await draftFigures(restored)
    expect(figures.size).toBe(1)
    expect(figures.get(1)).toEqual({ width: 4, height: 2, data })
    const inline = await inlineFigures(snapshot)
    for (const output of [asMarkdown(p, restored, inline), submittedMarkdown(snapshot, inline)]) {
      expect(output).toContain('![插图](' + data + ')\n\n图一 误差分布')
      expect(output).toContain('第 3 页')
      expect(output).not.toContain('private-')
    }
    const payload = await compileManuscript(p, restored)
    expect(payload.blocks[1]).toMatchObject({
      figure: png,
      text: '图一 误差分布',
      cite: { number: 1, page: 3 },
    })
    expect(JSON.stringify(payload)).not.toMatch(/private-|准确率|基线对照/)
    expect(read.mock.calls.every(([id]) => id === image.id)).toBe(true)
  })
  it('TeX、文稿包与自用资料包只包含已插入的图像及稿件出处', async () => {
    const { p, d, image, read } = await setup()
    const zip = unzipSync(await exportDraft(p, d))
    expect(zip['figures/1-2.png']).toEqual(bytes)
    expect(strFromU8(zip['1-分析.md'])).toContain('![插图](figures/1-2.png)')
    expect(strFromU8(zip['1-分析.tex'])).toBe(asTex(p, d))
    expect(asTex(p, d)).toContain('keepaspectratio]{figures/1-2.png}')
    const source = unzipSync(await exportDraft(p, d, true))
    expect(Object.keys(source).sort()).toEqual(['1-分析.tex', 'figures/1-2.png'])
    const project = unzipSync(await exportProject(p, false))
    expect(project['Drafts/figures/1-2.png']).toEqual(bytes)
    const origins = JSON.parse(strFromU8(project['Drafts/1-分析-出处.json']))
    expect(origins[1]).toMatchObject({
      runId: 'r',
      image: { kind: 'png', id: image.id, file: 'figures/1-2.png' },
    })
    expect(
      Object.values(project)
        .map((b) => strFromU8(b))
        .join(''),
    ).not.toMatch(/private-unused|never-included|private-chart|not-this-image|private-log/)
    expect(read.mock.calls.every(([id]) => id === image.id)).toBe(true)
  })
  it('Word、PPT 嵌入同一张 PNG，按宽高比显示，保留附加页码；长题和空题都不漏图或重复配图', async () => {
    const { p, d, block } = await setup()
    const doc = unzipSync(await exportWord(p, d))
    expect(doc['word/media/figure1.png']).toEqual(bytes)
    const xml = strFromU8(doc['word/document.xml'])
    expect(xml).toContain('图一 误差分布')
    expect(xml).toContain('第 3 页')
    expect(xml).toContain('cx="38100" cy="19050"')
    expect(xml).not.toMatch(/private-|准确率|基线对照/)
    block.text += '。'.repeat(260)
    expect(outline(p, d).map((r) => r.figureIndex)).toEqual([1, undefined])
    const deck = unzipSync(await slides(p, d))
    const media = Object.keys(deck).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.png'))
    expect(media).toHaveLength(1)
    expect(deck[media[0]]).toEqual(bytes)
    const page = strFromU8(deck['ppt/slides/slide2.xml'])
    expect(page).toContain('图一 误差分布')
    expect(page).toContain('第 3 页')
    expect(page).not.toMatch(/private-|准确率/)
    const size = page.match(/<p:pic>.*?<a:ext cx="(\d+)" cy="(\d+)"/s)
    expect(Number(size?.[1]) / Number(size?.[2])).toBeCloseTo(2, 4)
    block.text = ''
    expect(outline(p, d)[0].figureIndex).toBe(1)
    expect(strFromU8(unzipSync(await slides(p, d))['ppt/slides/slide2.xml'])).toContain('p:pic')
  })
  it('附件缺失、内容哈希失配、错误类型和混合选区均阻止导出，不会静默省略或替换', async () => {
    const { p, d, block, read } = await setup()
    await draftFigures(d)
    read.mockRejectedValueOnce(Error('missing'))
    await expect(inlineFigures(d)).rejects.toThrow('第 2 段')
    read.mockResolvedValue(new Uint8Array(bytes.length))
    for (const fn of [
      () => slides(p, d),
      () => exportWord(p, d),
      () => exportProject(p, false),
      () => exportDraft(p, d),
      () => compileManuscript(p, d),
    ])
      await expect(fn()).rejects.toThrow('实验插图')
    read.mockResolvedValue(bytes)
    block.image.kind = 'pdf'
    await expect(draftFigures(d)).rejects.toThrow('实验插图关联无效')
    block.image.kind = 'png'
    d.blocks[1].source = block.extraSources[0]
    await expect(draftFigures(d)).rejects.toThrow('实验插图关联无效')
    delete d.blocks[1].source
    delete d.blocks[1].image
    await expect(draftFigures(d)).rejects.toThrow('缺少有效选区')
  })
  it('同时预览同一张图只解码一次，再次导出仍重新验证附件', async () => {
    const { d, read } = await setup()
    await Promise.all([draftFigures(d), inlineFigures(d)])
    expect(read).toHaveBeenCalledTimes(1)
    await inlineFigures(d)
    expect(read).toHaveBeenCalledTimes(2)
  })
  it('Word 与排版按各自限制只缩小导出副本，编码超限时从原图再次采样', async () => {
    const { p, d } = await setup()
    const before = structuredClone(d)
    const file = { data, width: 4500, height: 3000 }
    vi.spyOn(files, 'imageFigure').mockResolvedValue(file)
    const drawImage = vi.fn()
    const encode = vi.fn((done: (b: Blob) => void) => done(new Blob([bytes], { type: 'image/png' })))
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = file.width
        naturalHeight = file.height
        decode = async () => {}
        removeAttribute = () => {}
      },
    )
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ drawImage }),
        toBlob: encode,
      }),
    })
    expect((await draftFigures(d)).get(1)).toEqual(file)
    expect(drawImage).not.toHaveBeenCalled()
    const word = (await draftFigures(d, 'word')).get(1)!
    expect(word.width * word.height).toBeLessThanOrEqual(4_000_000)
    expect(word.width / word.height).toBeCloseTo(1.5, 3)
    expect(word.resized).toBe(true)
    const tex = (await draftFigures(d, 'tex')).get(1)!
    expect(tex.width * tex.height).toBeLessThanOrEqual(8_000_000)
    expect(tex.width).toBeGreaterThan(word.width)
    expect(tex.width / tex.height).toBeCloseTo(1.5, 3)
    const resized = vi.fn()
    encode.mockImplementationOnce((done) => done({ size: 7 * 1024 ** 2 } as Blob))
    const payload = await compileManuscript(p, d, resized)
    expect(resized).toHaveBeenCalledWith(1)
    expect(payload.blocks[1].figure).toBe(png)
    expect(drawImage).toHaveBeenCalledTimes(4)
    const [first, retry] = drawImage.mock.calls.slice(-2)
    expect(retry[0]).toBe(first[0])
    expect(retry[3]).toBeLessThan(first[3])
    expect(await inlineFigures(d)).toEqual(new Map([[1, data]]))
    expect(d).toEqual(before)
  })
  it('保留整稿总像素和张数限制，超限时给出可操作的提示', async () => {
    const { p, d, block } = await setup()
    const render = vi.spyOn(files, 'imageFigure')
    render.mockResolvedValue({ data, width: 3000, height: 3000 })
    d.blocks = Array(4).fill(block)
    await expect(slides(p, d)).rejects.toThrow('总量')
    render.mockResolvedValue({ data, width: 4, height: 2 })
    d.blocks = Array(65).fill(block)
    await expect(exportDraft(p, d)).rejects.toThrow('64 张')
  })
})
