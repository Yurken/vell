import type { Start } from './protocol.ts'

export type Usage = { calls: number; input?: number; output?: number; partial?: boolean }

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
}

function tokens(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

// Counters in successive stream frames are cumulative for one provider call.
// Keep cache counters separate until this call ends. Chat and Responses already include them.
export class CallUsage {
  private readonly values = new Map<string, number>()
  constructor(private readonly provider: Start['provider']) {}

  observe(frame: unknown) {
    const item = object(frame)
    if (!item) return
    let envelope = item
    if (this.provider === 'responses') {
      if (item.type === 'response.completed' || item.type === 'response.incomplete') {
        envelope = object(item.response) ?? {}
      } else if (item.object !== 'response') return
    }
    if (this.provider === 'anthropic') {
      if (item.type === 'message_start') envelope = object(item.message) ?? {}
      else if (item.type !== 'message_delta' && item.type !== 'message') return
    }
    const counts = object(envelope.usage)
    if (!counts) return
    const keys = this.provider === 'openai' ? ['prompt_tokens', 'completion_tokens']
      : ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']
    for (const key of keys) {
      const n = tokens(counts[key])
      if (n !== undefined) this.values.set(key, n)
    }
  }

  get totals() {
    if (this.provider === 'openai') return {
      input: this.values.get('prompt_tokens'), output: this.values.get('completion_tokens'),
    }
    let input = this.values.get('input_tokens')
    if (this.provider === 'anthropic' && input !== undefined) {
      input = tokens(input + (this.values.get('cache_creation_input_tokens') ?? 0) + (this.values.get('cache_read_input_tokens') ?? 0))
    }
    return { input, output: this.values.get('output_tokens') }
  }
}

export function aggregate(calls: CallUsage[]): Usage | undefined {
  const totals = calls.map(call => call.totals)
  function sum(key: 'input' | 'output') {
    const reported = totals.flatMap(t => t[key] ?? [])
    if (reported.length > 0) return tokens(reported.reduce((a, b) => a + b))
  }
  const input = sum('input')
  const output = sum('output')
  if (input === undefined && output === undefined) return
  const partial = input === undefined || output === undefined ||
    totals.some(t => t.input === undefined || t.output === undefined)
  const usage: Usage = { calls: calls.length }
  if (input !== undefined) usage.input = input
  if (output !== undefined) usage.output = output
  if (partial) usage.partial = true
  return usage
}
