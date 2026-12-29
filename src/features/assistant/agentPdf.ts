import { invoke } from '@tauri-apps/api/core'
import { openPdfDocument } from '../reader/pdfDocument'
import { getText } from '../reader/usePdfFind'
import { cachedPages } from '../search/cache'
import { database } from '../workspace/storage'
import { chunk } from './projectTools'
import { screened } from './projectRecords'

export async function readFolderPdf(
  taskId: string,
  id: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
) {
  const { path, page, offset = 0 } = args
  if (
    typeof path !== 'string' ||
    !path ||
    typeof page !== 'number' ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    typeof offset !== 'number' ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    Object.keys(args).some((k) => !['path', 'page', 'offset'].includes(k))
  )
    throw Error('请使用关联文件夹内的相对路径和有效页码。')
  signal.throwIfAborted()
  const bytes = await invoke<ArrayBuffer>('assistant_workspace_pdf', { taskId, id }).catch(() => undefined)
  signal.throwIfAborted()
  if (!bytes) throw Error('无法读取此 PDF，请检查路径和文件大小。')
  return { path, ...(await readPage(new Uint8Array(bytes), page, offset, signal)) }
}

export async function readProjectPage(id: string, page: number, offset: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const pages = await cachedPages(id)
  signal.throwIfAborted()
  if (pages) return excerpt(pages[page - 1], page, pages.length, offset)
  const bytes = await database.readPdf(id).catch(() => undefined)
  signal.throwIfAborted()
  if (!bytes) throw Error('暂时无法读取这篇项目文献的原文。')
  return readPage(bytes, page, offset, signal)
}

function excerpt(raw: string | undefined, page: number, pageCount: number, offset: number) {
  if (page > pageCount) throw Error('页码超出原文范围，文献共 ' + pageCount + ' 页。')
  if (!raw?.trim()) throw Error('此页没有可提取的文字。')
  return { page, pageCount, ...chunk(screened(raw), offset) }
}

// Reading a page should never require building a full-text index.
export async function readPage(bytes: Uint8Array, page: number, offset: number, signal: AbortSignal) {
  const task = openPdfDocument(bytes)
  function destroy() {
    void task.destroy().catch(() => {})
  }
  signal.addEventListener('abort', destroy, { once: true })
  try {
    const doc = await task.promise
    const text = page <= doc.numPages ? await getText(doc, page) : undefined
    signal.throwIfAborted()
    return excerpt(text, page, doc.numPages, offset)
  } finally {
    signal.removeEventListener('abort', destroy)
    if (!signal.aborted) destroy()
  }
}
