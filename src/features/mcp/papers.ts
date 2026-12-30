import { uid, type Project, type Source } from '../../shared/model'
import { restorePaper } from '../library/removal'
import { checkedId, importOne } from '../workspace/original'
import { createPaper } from '../workspace/shared'
import { database } from '../workspace/storage'
import { pdfLines, translationSource } from '../reader/pdfLines'
import { type Args, offset, positive, string, tool } from './access'

export const readPages = tool(
  'read_pdf',
  '按页提取项目内 PDF 的文本，页码从 1 开始。无文本层的页面返回空串。',
  {
    projectId: string,
    paperId: string,
    page: positive,
    count: { ...positive, maximum: 10 },
  },
  ['projectId', 'paperId', 'page'],
)
export const importPdf = tool(
  'import_pdf',
  '从 PDF 字节导入文献，不接受本机路径。小文件传 fileName 和 base64。大文件每片不超过 1 MiB，首片传 fileName、final=false，后续传 uploadId 和已收字节数 offset，末片 final=true。',
  {
    projectId: string,
    fileName: { ...string, maxLength: 255 },
    base64: { ...string, maxLength: 1398104 },
    uploadId: string,
    offset,
    final: { type: 'boolean' },
  },
  ['projectId', 'base64'],
)

export async function pages(p: Project, args: Args, withLines = false) {
  const paper = p.papers.find((f) => f.id === args.paperId)
  if (!paper) throw Error('文献不存在或没有原文')
  const bytes = await database.readPdf(paper.id)
  await checkedId(bytes, paper.size, paper.id)
  const { openPdfDocument } = await import('../reader/pdfDocument')
  const { indexPage } = await import('../reader/shared')
  const task = openPdfDocument(bytes)
  try {
    const pdf = await task.promise
    const start = Number(args.page)
    if (start > pdf.numPages) throw Error('页码超出范围')
    const pages = []
    for (let i = start; i <= Math.min(start + Number(args.count ?? 1) - 1, pdf.numPages); i++) {
      const page = await pdf.getPage(i)
      const { items } = await page.getTextContent()
      const indexed = indexPage(items)
      const lines = withLines ? pdfLines(items, indexed, page.getViewport({ scale: 1 })) : undefined
      page.cleanup()
      pages.push({ page: i, text: indexed.text, ...(lines && { lines }) })
    }
    return { paperId: paper.id, total: pdf.numPages, pages }
  } finally {
    await task.destroy().catch(() => {})
  }
}

export async function checkSource(p: Project, source: Source, inPlace = false) {
  if (
    !source.paperId ||
    !Number.isSafeInteger(source.page) ||
    source.page < 1 ||
    typeof source.quote !== 'string' ||
    !source.quote.trim()
  )
    throw Error('请提供原文标识、页码和引文')
  const item = (await pages(p, { paperId: source.paperId, page: source.page }, inPlace)).pages[0]
  const plain = (s: string) => s.normalize('NFKC').replace(/\s+/g, '')
  if (!item?.text || !plain(item.text).includes(plain(source.quote)))
    throw Error('无法在该页核实引文，请先用 vell_read_pdf 核对原文')
  if (source.start !== undefined || source.end !== undefined) {
    if (
      !Number.isSafeInteger(source.start) ||
      !Number.isSafeInteger(source.end) ||
      (item.text.slice(source.start, source.end) !== source.quote &&
        !(inPlace && item.text.slice(source.start, source.end).replace(/\s+/gu, ' ') === source.quote))
    )
      throw Error('原文位置和引文不一致')
  }
  if (inPlace) return translationSource(source, item)
}

type Upload = {
  project: string
  id: string
  fileName: string
  parts: ArrayBuffer[]
  size: number
  time: number
}
export class PdfUpload {
  private current?: Upload
  async add(p: Project, args: Args, commit: (run: (p: Project) => unknown) => Promise<unknown>) {
    let data: string
    try {
      data = atob(String(args.base64))
    } catch {
      throw Error('PDF 编码无效')
    }
    if (!data.length || data.length > 1024 * 1024) throw Error('每片 PDF 数据应为 1 字节至 1 MiB')
    const now = Date.now()
    if (this.current && now - this.current.time > 300000) this.current = undefined
    if (!args.uploadId) {
      if (this.current) throw Error('一次只能上传一份 PDF，请完成上传或等待五分钟')
      const fileName = String(args.fileName ?? '')
      if (
        !/\.pdf$/i.test(fileName) ||
        /[/\\\p{Cc}]/u.test(fileName) ||
        !data.startsWith('%PDF-') ||
        args.offset
      )
        throw Error('首片应含 PDF 文件名和文件头')
      this.current = { project: p.id, id: uid(), fileName, parts: [], size: 0, time: now }
    }
    const upload = this.current
    if (
      !upload ||
      upload.project !== p.id ||
      (args.uploadId && (args.uploadId !== upload.id || args.offset !== upload.size))
    )
      throw Error('上传已失效或分片位置不符')
    if (upload.size + data.length > 128 * 1024 * 1024) {
      this.current = undefined
      throw Error('单份 PDF 不能超过 128 MiB')
    }
    upload.parts.push(Uint8Array.from(data, (c) => c.charCodeAt(0)).buffer)
    upload.size += data.length
    upload.time = now
    if (args.final === false) return { uploadId: upload.id, offset: upload.size }
    this.current = undefined
    const { id, name, size } = await importOne(
      new File(upload.parts, upload.fileName, { type: 'application/pdf' }),
    )
    return commit((project) => {
      const existing = restorePaper(project, id)
      if (!existing) project.papers.unshift(createPaper(id, name, size))
      return { projectId: p.id, paperId: id, size, added: !existing }
    })
  }
}
