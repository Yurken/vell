import { registerScopedTools } from './scoped-tools.ts'
import { randomUUID } from 'node:crypto'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Context } from '@deepseek-ai/cordis'
import type { Emit, Start } from './protocol.ts'

const output = {
  schema: { type: 'string' as const },
  render: (_args: unknown, text: string) => [{ type: 'text' as const, text }],
}

export function registerTools(ctx: Context, request: Start, emit: Emit) {
  registerScopedTools(ctx, request, emit)
  if (request.matrix) return
  const page = request.page
  if (page) {
    ctx.tools.register(
      defineTool({
        name: 'read_page',
        description: '读取已授权的当前页。没有其他页或其他文档的访问权限，无需参数。',
        parameters: {},
        output,
        async execute(args, { signal }) {
          signal.throwIfAborted()
          if (Object.keys(args).length) throw new Error('read_page 不接受参数。')
          emit({ type: 'tool', name: 'read_page' })
          return JSON.stringify(page)
        },
      }),
    )
  }

  let proposed = false
  ctx.tools.register(
    defineTool({
      name: 'propose_draft',
      description: '向用户展示一段待确认的文稿草案。仅当用户明确要求起草或改写时使用。此操作不会写入文稿。',
      parameters: { text: { type: 'string', required: true, description: '待预览的正文，不含工具说明。' } },
      output,
      async execute(args, { signal }) {
        signal.throwIfAborted()
        const text = args.text.trim()
        if (Object.keys(args).length !== 1 || !text || text.length > 24000) {
          throw new Error('请仅提供非空正文，最长 24000 个字符。')
        }
        if (proposed) throw new Error('已提交一份草案，请等待用户确认。')
        proposed = true
        emit({ type: 'tool', name: 'propose_draft' })
        emit({ type: 'proposal', proposalId: randomUUID(), text })
        return '草案已送交用户预览，尚未写入。'
      },
    }),
  )
}
