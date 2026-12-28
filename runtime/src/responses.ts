import { z } from 'zod'
import type { RequestMessage } from '@deepseek-ai/dsh-llm'
import { UserError } from './protocol.ts'

// Use only completed model outputs. Never treat an item reference or a provider-side
// tool as a Vell capability. The model cannot add system/developer input via replay.
const output = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('function_call'), call_id: z.string(), id: z.string().optional(),
    name: z.string(), arguments: z.string(), status: z.literal('completed').nullish(),
  }),
  z.object({
    type: z.literal('message'), id: z.string().optional(), role: z.literal('assistant'),
    content: z.array(z.discriminatedUnion('type', [
      z.object({ type: z.literal('output_text'), text: z.string() }),
      z.object({ type: z.literal('refusal'), refusal: z.string() }),
    ])),
    phase: z.enum(['commentary', 'final_answer']).nullish(),
  }),
  z.object({ type: z.literal('reasoning'), id: z.string().optional(), encrypted_content: z.string().nullish() }),
])
const packet = z.object({
  type: z.string().optional(),
  object: z.string().optional(),
  delta: z.string().optional(),
  output_index: z.int().nonnegative().optional(),
  item: z.unknown().optional(),
  response: z.unknown().optional(),
})
const complete = z.object({ status: z.literal('completed'), output: z.array(output) })

type Item = z.infer<typeof output>
export class ResponsesStream {
  readonly items = new Map<number, Item>()
  completed = false
  text = ''

  push(value: unknown) {
    if (this.completed) throw new UserError('重复的模型响应。')
    const event = packet.parse(value)
    if (event.type === 'response.failed' || event.type === 'error') {
      throw new UserError('Responses 请求失败，请检查接口类型、模型和工具支持。')
    }
    if (event.type === 'response.incomplete') throw new UserError('模型回复不完整，本轮未执行新的操作。')
    if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') {
      this.text += event.delta ?? ''
      return event.delta ?? ''
    }
    if (event.type === 'response.output_item.done' && event.output_index !== undefined) {
      if (this.items.has(event.output_index)) throw new UserError('重复的模型输出。')
      this.items.set(event.output_index, output.parse(event.item))
    }
    if (event.type !== 'response.completed' && event.object !== 'response') return ''
    this.completed = true
    const final = complete.parse(event.response ?? value)
    // Some compatible endpoints emit all items before an empty completed envelope.
    for (const [i, item] of final.output.entries()) this.items.set(i, item)
    const content = this.ordered.flatMap(item => item.type === 'message'
      ? item.content.map(part => part.type === 'output_text' ? part.text : part.refusal) : []).join('')
    if (this.text && content && this.text !== content) throw new UserError('模型流与最终内容不一致。')
    return this.text ? '' : content
  }

  get ordered() {
    return [...this.items].sort(([a], [b]) => a - b).map(([, item]) => item)
  }

  get replay() {
    return this.ordered.flatMap((item): unknown[] => {
      if (item.type === 'reasoning') return item.encrypted_content ? [{ ...item, summary: [] }] : []
      if (item.type === 'message') {
        const content = item.content.map(part => part.type === 'output_text' ? { ...part, annotations: [] } : part)
        return [{ ...item, status: 'completed', content }]
      }
      return [item]
    })
  }
}

export function responseInput(messages: RequestMessage[]) {
  const input: unknown[] = []
  for (const message of messages) {
    const text = message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
    if (message.role === 'user') input.push({ role: 'user', content: text })
    if (message.role === 'tool') input.push({ type: 'function_call_output', call_id: message.toolCallId, output: text })
    if (message.role === 'assistant') {
      const replay = message.source.replayState
      if (!replay || typeof replay !== 'object' || !('response' in replay) || !Array.isArray(replay.response)) {
        throw new UserError('无法恢复模型工具调用，请重新发起请求。')
      }
      input.push(...replay.response)
    }
  }
  return input
}
