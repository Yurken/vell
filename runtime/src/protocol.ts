import { z } from 'zod'
import type { Usage } from './usage.ts'

const id = z.string().min(1).max(256).regex(/^[^\x00-\x1f\x7f]+$/)
export const identity = z.object({
  v: z.literal(1),
  projectId: id,
  sessionId: id,
  taskId: id,
  attempt: z.int().positive(),
})
export type Identity = z.infer<typeof identity>
export const start = identity.extend({
  type: z.literal('start'),
  baseUrl: z.string().trim().min(1).max(2048),
  model: z.string().trim().min(1).max(256),
  apiKey: z.string().max(8192).nullish(),
  provider: z.enum(['openai', 'anthropic', 'responses']).default('openai'),
  tools: z.boolean().default(true),
  prompt: z.string().trim().min(1).max(64000),
  page: z.object({ number: z.int().positive(), text: z.string().max(128000), title: z.string().max(2048) }).nullish(),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(64000) })).max(100).nullish(),
  offline: z.boolean().default(false),
})
export type Start = z.infer<typeof start>

export const toolNames = ['read_page', 'propose_draft'] as const
export type TaskEvent =
  | { type: 'started' | 'done' | 'cancelled' }
  | { type: 'usage', usage: Usage }
  | { type: 'delta', text: string }
  | { type: 'error', message: string }
  | { type: 'tool', name: typeof toolNames[number] }
  | { type: 'proposal', text: string, proposalId: string }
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
  const suffix = { anthropic: '/messages', openai: '/chat/completions', responses: '/responses' }[request.provider]
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith(suffix) ? path : (path || '/v1') + suffix
  return url
}
