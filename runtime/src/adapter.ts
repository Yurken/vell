import { LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { endpoint, allowedTools, type Emit, type Start, UserError } from './protocol.ts'
import { payload } from './messages.ts'
import { CallUsage, aggregate } from './usage.ts'
import { decode } from './stream.ts'

/** One provider route per task. Credentials are never part of a DSH session. */
export class VellAdapter extends LlmAdapter {
  readonly url: URL
  private readonly seen = new Set<string>()
  private readonly calls: CallUsage[] = []
  failure?: UserError

  constructor(
    private readonly request: Start,
    private readonly emit: Emit,
  ) {
    super()
    this.url = endpoint(request)
  }

  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const { provider, model, apiKey, tools } = this.request
    const deadline = AbortSignal.timeout(120_000)
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline
    try {
      if (this.calls.length >= 6) throw new UserError('本次请求超过六轮，已停止调用模型。')
      const names = new Set(options.tools?.map((tool) => tool.name))
      const allowed = allowedTools(this.request)
      if (
        options.model !== model ||
        options.provider !== provider ||
        names.size !== allowed.length ||
        allowed.some((name) => !names.has(name))
      ) {
        throw new UserError('模型或工具范围不匹配。')
      }
      const headers = new Headers({ 'content-type': 'application/json', accept: 'text/event-stream' })
      if (provider === 'anthropic') {
        headers.set('anthropic-version', '2023-06-01')
        if (apiKey) headers.set('x-api-key', apiKey)
      } else if (apiKey) headers.set('authorization', 'Bearer ' + apiKey)
      const usage = new CallUsage(provider)
      this.calls.push(usage)
      const response = await fetch(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload(this.request, options)),
        signal,
        redirect: 'error',
      })
      if (!response.ok) {
        await response.body?.cancel()
        if (response.status === 401) {
          throw new UserError(
            apiKey
              ? '模型服务返回 HTTP 401，服务未接受当前 API 密钥。请核对密钥与服务地址是否匹配。'
              : '模型服务返回 HTTP 401，本次请求未携带 API 密钥。请在模型设置中填写密钥并保存。',
          )
        }
        if (tools && (response.status === 400 || response.status === 422)) {
          throw new UserError(
            '模型拒绝了请求，请检查接口类型和模型名称。若模型不支持工具，请使用仅文本模式。',
          )
        }
        throw new UserError('模型服务返回 HTTP ' + response.status + '，请检查地址、模型名称及凭据。')
      }
      yield* decode(response, provider, names, this.seen, usage)
    } catch (error) {
      this.failure =
        error instanceof UserError
          ? error
          : deadline.aborted
            ? new UserError('模型请求超时。')
            : new UserError('无法读取模型响应，请检查服务地址和接口类型。')
      throw this.failure
    } finally {
      const usage = aggregate(this.calls)
      if (usage) this.emit({ type: 'usage', usage })
    }
  }
}
