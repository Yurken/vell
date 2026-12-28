import type { GenerateOptions, RequestMessage } from '@deepseek-ai/dsh-llm'
import { responseInput } from './responses.ts'
import { type Start, UserError } from './protocol.ts'

function textOf(message: RequestMessage) {
  return message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
}

function reasoning(message: RequestMessage) {
  if (message.role !== 'assistant') return
  const state = message.source.replayState
  if (!state || typeof state !== 'object' || !('response' in state)) return
  if (typeof state.response === 'string') return state.response
}

function chatMessage(message: RequestMessage) {
  const content = textOf(message)
  if (message.role === 'tool') return { role: 'tool', tool_call_id: message.toolCallId, content }
  if (message.role === 'assistant') {
    const calls = message.content.flatMap(block => block.type === 'tool-call'
      ? [{ id: block.id, type: 'function', function: { name: block.name, arguments: block.arguments } }]
      : [])
    return {
      role: 'assistant',
      content: content || null,
      reasoning_content: reasoning(message),
      tool_calls: calls.length ? calls : undefined,
    }
  }
  if (message.role === 'user') return { role: 'user', content }
  throw new UserError('当前模型不支持该消息类型。')
}

function anthropicMessages(messages: RequestMessage[]) {
  const turns: { role: 'user' | 'assistant', content: unknown[] }[] = []
  for (const message of messages) {
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    const turn: typeof turns[number] = turns.at(-1)?.role === role ? turns.at(-1)! : { role, content: [] }
    if (turns.at(-1) !== turn) turns.push(turn)
    if (message.role === 'tool') {
      turn.content.push({ type: 'tool_result', tool_use_id: message.toolCallId, content: textOf(message), is_error: !!message.isError })
      continue
    }
    for (const block of message.content) {
      if (block.type === 'text') turn.content.push({ type: 'text', text: block.text })
      if (block.type === 'tool-call') {
        turn.content.push({ type: 'tool_use', id: block.id, name: block.name, input: JSON.parse(block.arguments) })
      }
    }
  }
  return turns
}

export function payload(request: Start, options: GenerateOptions) {
  const system = options.messages.filter(m => m.role === 'system').map(textOf).join('\n')
  const turn = options.messages.filter(m => m.role !== 'system' && m.role !== 'developer')
  const history = request.history ?? []
  const tools = (options.tools ?? []).map(({ name, description, parameters }) => ({
    name, description, parameters: { ...parameters, additionalProperties: false },
  }))
  const common = { model: request.model, stream: true }
  if (request.provider === 'responses') {
    return {
      ...common,
      store: false,
      instructions: system,
      include: ['reasoning.encrypted_content'],
      input: [...history, ...responseInput(turn)],
      tools: request.tools ? tools.map(tool => ({ type: 'function', ...tool, strict: false })) : undefined,
    }
  }
  if (request.provider === 'anthropic') {
    return {
      ...common,
      system,
      max_tokens: 4096,
      messages: [...history, ...anthropicMessages(turn)],
      tools: request.tools ? tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })) : undefined,
    }
  }
  return {
    ...common,
    stream_options: { include_usage: true },
    messages: [{ role: 'system', content: system }, ...history, ...turn.map(chatMessage)],
    tools: request.tools ? tools.map(tool => ({ type: 'function', function: tool })) : undefined,
  }
}
