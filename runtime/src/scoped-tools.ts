import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Context } from '@deepseek-ai/cordis'
import type { Emit, Start } from './protocol.ts'

const output = {
  schema: { type: 'string' as const },
  render: (_args: unknown, text: string) => [{ type: 'text' as const, text }],
}
const requiredText = { type: 'string', required: true } as const

export function registerScopedTools(ctx: Context, request: Start, emit: Emit) {
  const { corpus, matrix } = request
  if (matrix) {
    const proposed = new Set<string>()
    ctx.tools.register(
      defineTool({
        name: 'propose_matrix_patch',
        description:
          '提交一条待用户核对的对比项。code 为 E 编号，column 为方法、数据集或结果，text 为概述，quote 为所选材料中连续原句。不会写入对比表。',
        parameters: { code: requiredText, column: requiredText, text: requiredText, quote: requiredText },
        output,
        async execute(args, { signal }) {
          signal.throwIfAborted()
          const { code, column, text, quote } = args
          const material = matrix.find((row) => row.code === code)
          if (
            Object.keys(args).length !== 4 ||
            !material ||
            !['方法', '数据集', '结果'].includes(column) ||
            !text.trim() ||
            text.length > 1600 ||
            !quote.trim() ||
            !material.text.includes(quote) ||
            /[\r\n|｜]/u.test(text + quote) ||
            proposed.has(code + column) ||
            proposed.size >= 24
          )
            throw Error('请每列只提供一项建议，并逐字引用对应材料。')
          proposed.add(code + column)
          emit({ type: 'tool', name: 'propose_matrix_patch', row: [code, column, text, quote].join('｜') })
          return '已交给用户核对，尚未写入。'
        },
      }),
    )
    return
  }
  if (!corpus) return
  const { pages, runs } = corpus
  if (pages.length) {
    ctx.tools.register(
      defineTool({
        name: 'search_selected_papers',
        description:
          '在本轮勾选的文献页中按字面检索，返回至多 8 处匹配和对应页码。空字符串仅列出获授权的文献页。',
        parameters: { query: requiredText },
        output,
        async execute(args, { signal }) {
          signal.throwIfAborted()
          if (Object.keys(args).length !== 1 || args.query.length > 200) throw Error('检索词最多 200 字符。')
          const query = args.query.trim().toLowerCase()
          const indices: number[] = []
          const hits = pages.flatMap(({ text, ...ref }, i) => {
            if (!query) return [ref]
            const at = text.toLowerCase().indexOf(query)
            if (at < 0 || indices.length >= 8) return []
            indices.push(i)
            return [{ ...ref, excerpt: text.slice(Math.max(0, at - 90), at + query.length + 90) }]
          })
          emit({ type: 'tool', name: 'search_selected_papers', pages: indices })
          return JSON.stringify(hits)
        },
      }),
    )
    ctx.tools.register(
      defineTool({
        name: 'read_selected_page',
        description: '按检索结果返回的临时文献编号 paperId 和实际页码 page 读取本轮勾选的文字。',
        parameters: { paperId: requiredText, page: { type: 'integer', required: true } },
        output,
        async execute(args, { signal }) {
          signal.throwIfAborted()
          const i = pages.findIndex((row) => row.paperId === args.paperId && row.page === args.page)
          if (Object.keys(args).length !== 2 || i < 0) throw Error('未获授权的文献或页码。')
          emit({ type: 'tool', name: 'read_selected_page', pages: [i] })
          return JSON.stringify(pages[i])
        },
      }),
    )
  }
  if (pages.length > 1)
    ctx.tools.register(
      defineTool({
        name: 'read_selected_pages',
        description:
          '按授权列表顺序批量读取多篇文献的完整页。offset 从 0 开始，count 为 1 到 8。逐页核对时使用 nextOffset 继续，返回 null 表示已到末尾。',
        parameters: {
          offset: { type: 'integer', required: true },
          count: { type: 'integer', required: true },
        },
        output,
        async execute(args, { signal }) {
          signal.throwIfAborted()
          const { offset, count } = args
          if (
            Object.keys(args).length !== 2 ||
            !Number.isInteger(offset) ||
            !Number.isInteger(count) ||
            offset < 0 ||
            offset >= pages.length ||
            count < 1 ||
            count > 8
          )
            throw Error('未获授权的文献或页码。')
          let end = offset,
            units = 0
          for (const page of pages.slice(offset, offset + count)) {
            const text = JSON.stringify(page)
            const size = Math.ceil((text.length + 2 * text.replace(/[\x00-\x7f]/g, '').length) / 3)
            if (end > offset && units + size > 10922) break
            units += size
            end++
          }
          emit({
            type: 'tool',
            name: 'read_selected_pages',
            pages: Array.from({ length: end - offset }, (_, i) => offset + i),
          })
          return JSON.stringify({
            pages: pages.slice(offset, end),
            total: pages.length,
            nextOffset: end < pages.length ? end : null,
          })
        },
      }),
    )
  if (runs.length)
    ctx.tools.register(
      defineTool({
        name: 'inspect_selected_runs',
        description: '读取本轮勾选的实验摘要，仅含用户预览的字段。无需参数。',
        parameters: {},
        output,
        async execute(args, { signal }) {
          signal.throwIfAborted()
          if (Object.keys(args).length) throw Error('本工具不接受参数。')
          emit({ type: 'tool', name: 'inspect_selected_runs' })
          return JSON.stringify(runs)
        },
      }),
    )
}
