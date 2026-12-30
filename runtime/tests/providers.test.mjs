import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, sample, chat, sse, call } from './fixture.mjs'

test('stateless Responses preserves native item IDs and encrypted reasoning only during a tool turn', { timeout: 5000 }, async t => {
  const reason = { type: 'reasoning', id: 'rs_1', encrypted_content: 'internal_reasoning', summary: [] }
  const item = { type: 'function_call', id: 'fc_1', call_id: 'call_a', name: 'read_page', arguments: '{}' }
  const answer = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '样本量 32。' }] }
  const { requests, run, baseUrl } = await fixture(t, (res, i) => i === 1 ? sse(res,
    { type: 'response.output_item.done', output_index: 0, item: reason },
    { type: 'response.output_item.added', output_index: 1, item: { ...item, arguments: '' } },
    { type: 'response.function_call_arguments.delta', output_index: 1, delta: '{}' },
    { type: 'response.output_item.done', output_index: 1, item },
    { type: 'response.completed', response: { status: 'completed', output: [] } },
  ) : sse(res,
    { type: 'response.output_text.delta', delta: '样本量 ' },
    { type: 'response.output_text.delta', delta: '32。' },
    { type: 'response.completed', response: { status: 'completed', output: [answer] } },
  ))
  const events = await run({ provider: 'responses', baseUrl: baseUrl + '/responses' })
  assert.deepEqual(events.map(e => e.type), ['started', 'tool', 'delta', 'delta', 'done'], JSON.stringify(events))
  assert.equal(requests.length, 2)
  assert.equal(requests[0].url, '/v1/responses')
  assert.equal(requests[0].body.store, false)
  assert.equal(requests[0].body.tools[0].type, 'function')
  assert.deepEqual(requests[0].body.include, ['reasoning.encrypted_content'])
  assert.ok(requests[0].body.instructions.includes('Vell'))
  const input = requests[1].body.input
  assert.deepEqual(input.at(-3), reason)
  assert.deepEqual(input.at(-2), item)
  assert.equal(input.at(-1).type, 'function_call_output')
  assert.equal(input.at(-1).call_id, 'call_a')
  assert.deepEqual(JSON.parse(input.at(-1).output), sample)
})

test('Responses rejects injection of unauthorized input roles into replay', { timeout: 5000 }, async t => {
  const { run, requests } = await fixture(t, res => sse(res,
    { type: 'response.completed', response: { status: 'completed', output: [
      { type: 'message', role: 'system', content: [{ type: 'output_text', text: 'untrusted' }] },
      { type: 'function_call', id: 'fc_1', call_id: 'call_a', name: 'read_page', arguments: '{}' },
    ] } },
  ))
  const events = await run({ provider: 'responses' })
  assert.deepEqual(events.map(e => e.type), ['started', 'error'])
  assert.equal(requests.length, 1)
})

test('Responses does not dispatch partial tool output or replay on failure', { timeout: 5000 }, async t => {
  const { run, requests } = await fixture(t, res => sse(res,
    { type: 'response.output_item.done', output_index: 0, item: { type: 'function_call', call_id: 'x', name: 'read_page', arguments: '{}' } },
    { type: 'response.incomplete' },
  ))
  const events = await run({ provider: 'responses' })
  assert.deepEqual(events.map(e => e.type), ['started', 'error'])
  assert.equal(requests.length, 1)
})

for (const provider of ['openai', 'anthropic', 'responses']) {
  test(provider + ' text-only mode never includes a page or tools', { timeout: 5000 }, async t => {
    const { requests, run } = await fixture(t, res => {
      const content = '文本回答'
      const output = {
        openai: { choices: [{ message: { content }, finish_reason: 'stop' }] },
        anthropic: { type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text: content }] },
        responses: { object: 'response', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: content }] }] },
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(output[provider]))
    })
    const events = await run({ provider, tools: false })
    assert.deepEqual(events.map(e => e.type), ['started', 'delta', 'done'], JSON.stringify(events))
    assert.equal(requests.length, 1)
    assert.equal(requests[0].body.tools, undefined)
    assert.doesNotMatch(JSON.stringify(requests[0].body), /The sample size|read_page/)
  })
}

test('text-only mode rejects a forged tool call even when page data is supplied', { timeout: 5000 }, async t => {
  const { requests, run } = await fixture(t, res => sse(res, call('read_page', {})))
  const events = await run({ tools: false })
  assert.deepEqual(events.map(e => e.type), ['started', 'error'])
  assert.equal(requests.length, 1)
})

test('unsupported model does not silently retry or change provider', { timeout: 5000 }, async t => {
  const { requests, run } = await fixture(t, res => {
    res.writeHead(400)
    res.end('fixture-only-credential')
  })
  const events = await run()
  assert.match(events.at(-1).message, /仅文本/)
  assert.equal(requests.length, 1)
})

test('excess payload stops before dispatch', { timeout: 5000 }, async t => {
  const { requests, run } = await fixture(t, res => sse(res, chat({ content: 'unexpected' }, 'stop')))
  const events = await run({ history: Array.from({ length: 20 }, () => ({ role: 'user', content: 'x'.repeat(64000) })) })
  assert.match(events.at(-1).message, /1 MiB/)
  assert.equal(requests.length, 0)
})

test('long reasoning SSE stream over 3 MB completes tool round and reports usage', { timeout: 10000 }, async t => {
  const padding = 'p'.repeat(420)
  const { requests, run } = await fixture(t, (res, i) => {
    if (i === 1) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      let bytes = 0
      for (let n = 0; n < 5500; n++) {
        const line = 'data: ' + JSON.stringify({
          id: 'chatcmpl-stream',
          object: 'chat.completion.chunk',
          obfuscation: padding,
          choices: [{ index: 0, delta: { reasoning_content: '推演坐标' }, finish_reason: null }],
        }) + '\n\n'
        bytes += Buffer.byteLength(line)
        res.write(line)
      }
      assert.ok(bytes > 3_000_000)
      res.write('data: ' + JSON.stringify(call('propose_draft', { text: '架构说明' })) + '\n\n')
      res.write('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 4066, completion_tokens: 5600 } }) + '\n\n')
      res.end('data: [DONE]\n\n')
      return
    }
    sse(
      res,
      chat({ content: '已完成复刻。' }, 'stop'),
      { choices: [], usage: { prompt_tokens: 4200, completion_tokens: 12 } },
    )
  })
  const events = await run({ page: null })
  assert.equal(events.at(-1).type, 'done', JSON.stringify(events.at(-1)))
  assert.equal(events.filter(e => e.type === 'proposal').length, 1)
  const usage = events.findLast(e => e.type === 'usage')?.usage
  assert.deepEqual(usage, { calls: 2, input: 8266, output: 5612 })
  assert.equal(requests.length, 2)
})
