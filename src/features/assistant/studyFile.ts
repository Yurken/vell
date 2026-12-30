import type { Paper, StudyTarget } from '../../shared/model'
import { endPage } from '../reader/studyRecords'
import { findMatches } from '../reader/shared'
import { checkedId } from '../workspace/original'
import { database } from '../workspace/storage'
import { screened } from './projectRecords'
import { checkArgs, chunk, snippet } from './projectTools'

// This handle is created only when the agent first requests the file. Reuse
// one verified PDF for all subsequent calls, and release it with the task.
export async function openOriginal(paper: Paper, signal: AbortSignal) {
  const [{ openPdfDocument }, { getText }] = await Promise.all([
    import('../reader/pdfDocument'),
    import('../reader/usePdfFind'),
  ])
  signal.throwIfAborted()
  const bytes = await database.readPdf(paper.id)
  await checkedId(bytes, paper.size, paper.id)
  signal.throwIfAborted()
  const task = openPdfDocument(bytes)
  signal.addEventListener('abort', () => void task.destroy().catch(() => {}), { once: true })
  const pdf = await task.promise
  return {
    total: pdf.numPages,
    async read(page: number) {
      signal.throwIfAborted()
      const text = await getText(pdf, page)
      signal.throwIfAborted()
      return screened(text)
    },
  }
}

export function studyFile(
  paper: Paper,
  alias: string,
  target: StudyTarget,
  signal: AbortSignal,
  open = openOriginal,
) {
  let file: ReturnType<typeof openOriginal> | undefined
  const end = endPage(target)
  return async (name: string, args: Record<string, unknown>) => {
    signal.throwIfAborted()
    if (!['read_paper', 'search_paper'].includes(name) || paper.id !== target.paperId || args.id !== alias)
      throw Error('本次仅允许查阅指定的文献文件。')
    const { page, offset, query } = checkArgs(name, args)
    if (name === 'read_paper' && (page < target.start || page > end)) throw Error('该页不在本次研读范围内。')
    const doc = await (file ??= open(paper, signal))
    signal.throwIfAborted()
    if (end > doc.total) throw Error('研读范围超出文献页数。')
    if (name === 'read_paper') {
      const text = await doc.read(page)
      if (!text.trim()) throw Error('第 ' + page + ' 页没有可读取的文字。')
      if (offset >= text.length) throw Error('请使用上一段返回的 nextOffset。')
      const part = chunk(text, offset)
      return {
        result: { id: alias, page, pageCount: doc.total, ...part },
        label: '阅读文献 · 第 ' + page + ' 页',
        sources: [{ paperId: paper.id, page, quote: '' }],
        coverage: { id: String(page), offset, length: part.text.length, size: text.length },
      }
    }
    const items = []
    let nextOffset: number | null = null
    for (let i = offset; i < target.count; i++) {
      signal.throwIfAborted()
      const n = target.start + i
      const text = await doc.read(n)
      const hit = findMatches(text, query, 1)[0]
      if (hit) items.push({ page: n, ...snippet(text, hit.start, hit.end) })
      if (items.length >= 8) {
        if (i + 1 < target.count) nextOffset = i + 1
        break
      }
    }
    return {
      result: { id: alias, pageCount: doc.total, items, nextOffset },
      label: '检索文献 · ' + items.length + ' 条',
    }
  }
}
