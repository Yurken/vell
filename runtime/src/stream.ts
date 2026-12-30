import { z } from 'zod'
import type { CallUsage } from './usage.ts'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { ResponsesStream } from './responses.ts'
import { type Start, UserError } from './protocol.ts'

const malformed = () => new UserError('模型返回的内容不完整或格式不受支持。')
const field = z.string().nullish()
const index = z.int().nonnegative().optional()
const chatPart = z.object({
  content: field, reasoning_content: field,
  tool_calls: z.array(z.object({ index, id: field, function: z.object({ name: field, arguments: field }) })).nullish(),
})
const chatFrame = z.object({
  choices: z.array(z.object({
    index, finish_reason: field, delta: chatPart.nullish(), message: chatPart.nullish(),
  })),
})
const content = z.object({ type: z.string(), text: field, name: field, id: field, input: z.unknown().optional() })
const anthropicFrame = z.object({
  type: z.string(), index, stop_reason: field,
  content: z.array(content).optional(),
  content_block: content.optional(),
  delta: z.object({ type: field, text: field, partial_json: field, stop_reason: field }).optional(),
})

const MAX_FRAME = 8 * 1024 * 1024
const MAX_RESPONSE = 48 * 1024 * 1024

async function* events(response: Response) {
  if (!response.body) throw malformed()
  const json = response.headers.get('content-type')?.includes('application/json')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = ''
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > MAX_RESPONSE || (json && size > MAX_FRAME)) {
      throw new UserError('模型回复超出限制，请缩小范围。')
    }
    buffer += decoder.decode(chunk, { stream: true })
    if (json) continue
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    if (buffer.length > MAX_FRAME) throw new UserError('模型回复超出限制，请缩小范围。')
    for (const line of lines) {
      if (line.length > MAX_FRAME) throw new UserError('模型回复超出限制，请缩小范围。')
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      if (data) yield JSON.parse(data) as unknown
    }
  }
  buffer += decoder.decode()
  if (json) yield JSON.parse(buffer) as unknown
  else if (buffer.startsWith('data:') && buffer.slice(5).trim() !== '[DONE]') {
    yield JSON.parse(buffer.slice(5).trim()) as unknown
  }
}

interface Call { id: string; name: string; args: string }
export async function* decode(response: Response, provider: Start['provider'], names: Set<string>, seen: Set<string>, usage: CallUsage): AsyncGenerator<StreamChunk> {
  const calls = new Map<number, Call>()
  const responses = provider === 'responses' ? new ResponsesStream() : undefined
  let text = ''
  let reasoning = ''
  let stop: string | null | undefined
  for await (const value of events(response)) {
    usage.observe(value)
    let delta = ''
    if (responses) {
      delta = responses.push(value)
      if (responses.completed) {
        for (const item of responses.ordered) {
          if (item.type === 'function_call') {
            calls.set(calls.size, { id: item.call_id, name: item.name, args: item.arguments })
          }
        }
        stop = calls.size ? 'tool_calls' : 'stop'
      }
    } else if (provider === 'anthropic') {
      const event = anthropicFrame.parse(value)
      if (event.type === 'error') throw malformed()
      if (event.type === 'message') {
        for (const [i, block] of (event.content ?? []).entries()) {
          if (block.type === 'text') delta += block.text ?? ''
          if (block.type === 'tool_use') calls.set(i, { id: block.id ?? '', name: block.name ?? '', args: JSON.stringify(block.input ?? {}) })
        }
        stop = event.stop_reason
      }
      if (event.type === 'content_block_start' && event.content_block?.type === 'tool_use') {
        const { id, name } = event.content_block
        calls.set(event.index ?? 0, { id: id ?? '', name: name ?? '', args: '' })
      }
      if (event.type === 'content_block_delta') {
        if (event.delta?.type === 'text_delta') delta = event.delta.text ?? ''
        if (event.delta?.type === 'input_json_delta') {
          const call = calls.get(event.index ?? 0)
          if (!call) throw malformed()
          call.args += event.delta.partial_json ?? ''
        }
      }
      if (event.type === 'message_delta') stop = event.delta?.stop_reason
    } else {
      const choice = chatFrame.parse(value).choices[0]
      if (!choice) continue
      if (choice.index && choice.index !== 0) throw malformed()
      const part = choice.delta ?? choice.message
      delta = part?.content ?? ''
      reasoning += part?.reasoning_content ?? ''
      if (reasoning.length > 512000) throw new UserError('模型回复过长，请缩小范围。')
      for (const [i, call] of (part?.tool_calls ?? []).entries()) {
        const key = call.index ?? i
        const target = calls.get(key) ?? { id: '', name: '', args: '' }
        target.id += call.id ?? ''
        target.name += call.function.name ?? ''
        target.args += call.function.arguments ?? ''
        calls.set(key, target)
      }
      if (choice.finish_reason) stop = choice.finish_reason
    }
    if (calls.size > 4 || calls.size + seen.size > 12) throw new UserError('本轮工具调用已达上限。')
    if (delta) {
      if (!text) yield { type: 'block-start', index: 0, blockType: 'text' }
      text += delta
      if (text.length > 64000) throw new UserError('模型回复过长，请缩小范围。')
      yield { type: 'text-delta', index: 0, text: delta }
    }
  }

  // Never execute a partially streamed call or an unadvertised tool.
  const truncated = stop === 'length' || stop === 'max_tokens'
  if (!truncated && (!stop || !['tool_calls', 'tool_use', 'end_turn', 'stop', 'stop_sequence'].includes(stop))) throw malformed()
  if (text) yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  if (truncated) {
    yield { type: 'finish', reason: { kind: 'max-tokens' } }
    return
  }
  if (!calls.size && !text.trim()) throw malformed()
  if ((stop === 'tool_calls' || stop === 'tool_use') !== !!calls.size) throw malformed()
  let cursor = text ? 1 : 0
  for (const { id, name, args } of calls.values()) {
    if (!names.has(name)) throw new UserError('模型请求了未授权的工具，本轮已停止。')
    if (!id || seen.has(id) || id.length > 256 || args.length > 100000) throw malformed()
    seen.add(id)
    const raw = args || '{}'
    if (provider === 'anthropic') JSON.parse(raw)
    const key = ToolCallId(id)
    yield { type: 'block-start', index: cursor, blockType: 'tool-call' }
    yield { type: 'tool-call-delta', index: cursor, id: key, name, argumentsDelta: raw }
    yield { type: 'block-end', index: cursor++, block: { type: 'tool-call', id: key, name, arguments: raw } }
  }
  yield {
    type: 'finish',
    reason: { kind: calls.size ? 'tool-calls' : 'stop' },
    ...(responses ? { replayState: { response: responses.replay } } : reasoning && { replayState: { response: reasoning } }),
  }
}
