import { z } from 'zod'
import type { Usage } from './usage.ts'

const id = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[^\x00-\x1f\x7f]+$/)
export const identity = z.object({
  v: z.literal(1),
  projectId: id,
  sessionId: id,
  taskId: id,
  attempt: z.int().positive(),
})
export type Identity = z.infer<typeof identity>
export const start = identity
  .extend({
    type: z.literal('start'),
    baseUrl: z.string().trim().min(1).max(2048),
    model: z.string().trim().min(1).max(256),
    apiKey: z.string().max(8192).nullish(),
    provider: z.enum(['openai', 'anthropic', 'responses']).default('openai'),
    tools: z.literal(true).default(true),
    prompt: z.string().trim().min(1).max(64000),
    modelChanged: z.boolean().optional(),
    page: z
      .object({ number: z.int().positive(), text: z.string().max(128000), title: z.string().max(2048) })
      .nullish(),
    corpus: z
      .strictObject({
        pages: z
          .array(
            z.strictObject({
              paperId: z.string().regex(/^P[1-9]\d?$/),
              page: z.int().positive(),
              label: z.string().max(2048),
              text: z.string().min(1).max(64000),
            }),
          )
          .max(64),
        runs: z
          .array(z.strictObject({ label: z.string().max(2048), text: z.string().min(1).max(64000) }))
          .max(24),
      })
      .optional(),
    matrix: z
      .array(z.strictObject({ code: z.string().regex(/^E[1-9]\d?$/), text: z.string().min(1).max(64000) }))
      .min(1)
      .max(24)
      .optional(),
    history: z
      .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(64000) }))
      .max(100)
      .nullish(),
    offline: z.boolean().default(false),
  })
  .refine((r) => {
    if (!r.corpus && !r.matrix) return true
    if (!r.tools || r.page || r.history?.length || (r.corpus && r.matrix)) return false
    if (r.matrix) return new Set(r.matrix.map((row) => row.code)).size === r.matrix.length
    const { pages, runs } = r.corpus!
    return (
      !!(pages.length + runs.length) &&
      new Set(pages.map((p) => p.paperId + '-' + p.page)).size === pages.length
    )
  })
export type Start = z.infer<typeof start>

export const toolNames = [
  'read_page',
  'read_selected_pages',
  'propose_draft',
  'search_selected_papers',
  'read_selected_page',
  'inspect_selected_runs',
  'propose_matrix_patch',
] as const
export function allowedTools(request: Start): readonly (typeof toolNames)[number][] {
  if (!request.tools) return []
  if (request.matrix) return ['propose_matrix_patch']
  return toolNames.filter((name) => {
    switch (name) {
      case 'read_page':
        return !!request.page
      case 'propose_draft':
        return true
      case 'read_selected_pages':
        return (request.corpus?.pages.length ?? 0) > 1
      case 'search_selected_papers':
      case 'read_selected_page':
        return !!request.corpus?.pages.length
      case 'inspect_selected_runs':
        return !!request.corpus?.runs.length
      default:
        return false
    }
  })
}
export type TaskEvent =
  | { type: 'started' | 'done' | 'cancelled' }
  | { type: 'usage'; usage: Usage }
  | { type: 'delta'; text: string }
  | { type: 'error'; message: string }
  | { type: 'tool'; name: (typeof toolNames)[number]; pages?: number[]; row?: string }
  | { type: 'proposal'; text: string; proposalId: string }
export type Emit = (event: TaskEvent) => void

/** Only errors with fixed operator-facing labels may travel on stdout. */
export class UserError extends Error {}
export function endpoint(request: Start): URL {
  const url = URL.parse(request.baseUrl)
  if (!url || url.username || url.password || url.search || url.hash) {
    throw new UserError('请检查模型服务地址，地址中不能包含凭据、查询参数或片段。')
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (request.offline && !local) throw new UserError('仅本地模式无法连接远程模型。')
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new UserError('远程模型服务必须使用 HTTPS。')
  }
  if (url.hostname === 'localhost' && request.offline) url.hostname = '127.0.0.1'
  const suffix = { anthropic: '/messages', openai: '/chat/completions', responses: '/responses' }[
    request.provider
  ]
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith(suffix) ? path : (path || '/v1') + suffix
  return url
}
