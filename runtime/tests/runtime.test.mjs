import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, chat, sse, call, sample } from './fixture.mjs'

test('DSH reads page seven only on demand, streams a reply and previews one draft', { timeout: 8000 }, async t => {
  const { requests, run } = await fixture(t, (res, i) => {
    if (i === 1) return sse(res, chat({ reasoning_content: 'internal_reasoning' }), call('read_page', {}))
    if (i === 2) return sse(res,
      chat({ tool_calls: [{ index: 0, id: 'call_2', function: { name: 'propose_draft', arguments: '{"text":"' } }] }),
      chat({ tool_calls: [{ index: 0, function: { arguments: '样本共 32 份。"}' } }] }, 'tool_calls'))
    sse(res, chat({ content: '请确认' }), chat({ content: '草稿。' }, 'stop'))
  })
  const events = await run({ history: [{ role: 'user', content: '我们只讨论样本量。' }, { role: 'assistant', content: '好的。' }] })
  assert.deepEqual(events.map(e => e.type), ['started', 'tool', 'tool', 'proposal', 'delta', 'delta', 'done'], JSON.stringify(events))
  assert.deepEqual(events.filter(e => e.type === 'tool').map(e => e.name), ['read_page', 'propose_draft'])
  assert.equal(events[3].text, '样本共 32 份。')
  assert.match(events[3].proposalId, /^[a-f\d-]+$/)
  assert.equal(events.filter(e => e.type === 'delta').map(e => e.text).join(''), '请确认草稿。')
  assert.equal(requests.length, 3)
  for (const req of requests) {
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(req.headers.authorization, 'Bearer fixture-only-credential')
    assert.equal(req.body.model, 'test-chat')
    assert.deepEqual(req.body.tools.map(x => x.function.name).sort(), ['propose_draft', 'read_page'])
    assert.doesNotMatch(JSON.stringify(req.body), /fixture-only-credential/)
  }
  assert.doesNotMatch(JSON.stringify(requests[0].body), /The sample size is 32/)
  assert.deepEqual(requests[0].body.messages.map(m => m.role), ['system', 'user', 'assistant', 'user'])
  assert.deepEqual(JSON.parse(requests[1].body.messages.at(-1).content), sample)
  assert.equal(requests[1].body.messages.at(-1).tool_call_id, 'call_1')
  assert.equal(requests[1].body.messages.at(-2).reasoning_content, 'internal_reasoning')
  assert.match(requests[2].body.messages.at(-1).content, /尚未写入/)
})

test('a model handoff keeps prior turns and adds a single notice without a synthetic user turn', async t => {
  const { requests, run } = await fixture(t, res => sse(res, chat({ content: '继续' }, 'stop')))
  const history = [{ role: 'user', content: '读论文' }, { role: 'assistant', content: 'xERTE' }]
  await run({ modelChanged: true, history })
  const { messages } = requests[0].body
  assert.equal(messages[0].content.split('本轮已切换模型').length, 2)
  assert.deepEqual(messages.slice(1, -1), history)
  assert.equal(messages.at(-1).role, 'user')
  assert.equal('modelChanged' in requests[0].body, false)
})

test('offline mode rejects a remote model before a request', { timeout: 3000 }, async t => {
  const { run } = await fixture(t)
  const events = await run({ baseUrl: 'https://example.invalid/v1' })
  assert.match(events.at(-1).message, /本地/)
})

test('caller cannot follow a redirect, including a loopback redirect', { timeout: 5000 }, async t => {
  const { run, requests } = await fixture(t, res => {
    res.writeHead(307, { location: '/must-not-follow' })
    res.end('fixture-only-credential')
  })
  const events = await run()
  assert.equal(events.at(-1).type, 'error')
  assert.equal(requests.length, 1)
})

test('only active project may cancel a live model stream', { timeout: 5000 }, async t => {
  const { run, requests, send } = await fixture(t, res => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write('data: ' + JSON.stringify(chat({ content: '内容片段' })) + '\n\n')
  })
  const events = await run({}, e => {
    if (e.type === 'started') send({ type: 'cancel', projectId: 'other-project' })
    if (e.type === 'delta') send({ type: 'cancel' })
  })
  assert.deepEqual(events.map(e => e.type), ['started', 'delta', 'cancelled'])
  assert.equal(requests.length, 1)
})

for (const name of ['shell', 'spawn_agent', 'read_page']) {
  test('reject unavailable tool ' + name, { timeout: 5000 }, async t => {
    const { run, requests } = await fixture(t, res => sse(res, call(name, {})))
    const events = await run({ page: null })
    assert.deepEqual(events.map(e => e.type), ['started', 'error'])
    assert.match(events.at(-1).message, /未授权/)
    assert.equal(requests.length, 1)
    assert.deepEqual(requests[0].body.tools.map(t => t.function.name), ['propose_draft'])
  })
}

test('tool cannot request a different page or file', { timeout: 5000 }, async t => {
  const { run, requests } = await fixture(t, (res, i) => i === 1
    ? sse(res, call('read_page', { page: 2, file: 'elsewhere' }))
    : sse(res, chat({ content: '请求已被拒绝。' }, 'stop')))
  const events = await run()
  assert.deepEqual(events.map(e => e.type), ['started', 'delta', 'done'])
  assert.equal(requests.length, 2)
  assert.doesNotMatch(JSON.stringify(requests), /The sample size is 32/)
  assert.match(requests[1].body.messages.at(-1).content, /read_page/)
})

test('reject unauthorized tool before dispatching any member of that turn', { timeout: 5000 }, async t => {
  const { run } = await fixture(t, res => sse(res, chat({ tool_calls: [
    {index: 0, id: 'a', function: { name: 'propose_draft', arguments: '{"text":"稿件"}' } },
    {index: 1, id: 'b', function: { name: 'delegate', arguments: '{}' } },
  ] }, 'tool_calls')))
  const events = await run()
  assert.deepEqual(events.map(e => e.type), ['started', 'error'])
})

test('do not act on incomplete tool calls', { timeout: 5000 }, async t => {
  const { run } = await fixture(t, res => sse(res, chat({ tool_calls: [
    { index: 0, id: 'x', function: { name: 'propose_draft', arguments: '{"text":"正文"}' } },
  ] })))
  const events = await run()
  assert.deepEqual(events.map(e => e.type), ['started', 'error'])
})

test('replayed tool id does not create a second proposal', { timeout: 5000 }, async t => {
  const { run, requests } = await fixture(t, res => sse(res, call('propose_draft', { text: '初稿' })))
  const events = await run()
  assert.deepEqual(events.map(e => e.type), ['started', 'tool', 'proposal', 'error'])
  assert.equal(requests.length, 2)
})

test('upstream authentication failure does not echo sensitive body or credentials', { timeout: 5000 }, async t => {
  const { run } = await fixture(t, res => {
    res.writeHead(401)
    res.end('fixture-only-credential')
  })
  const events = await run()
  assert.deepEqual(events.map(e => e.type), ['started', 'error'])
  assert.match(events.at(-1).message, /401.*未接受当前 API 密钥/)
})

test('anonymous requests explain a missing key without echoing the upstream error', { timeout: 5000 }, async t => {
  const { run, requests } = await fixture(t, res => {
    res.writeHead(401)
    res.end('fixture-only-credential')
  })
  const events = await run({ apiKey: '' })
  assert.equal(requests[0].headers.authorization, undefined)
  assert.match(events.at(-1).message, /401.*未携带 API 密钥/)
})

test('Anthropic messages with tool selection, tool result and segmented text', { timeout: 5000 }, async t => {
  const { requests, run } = await fixture(t, (res, i) => i === 1 ? sse(res,
    { type: 'message_start' },
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_page', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{}' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
    { type: 'message_stop' },
  ) : sse(res,
    { type: 'message_start' },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '第 7 页' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '记录了 32 份样本。' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    { type: 'message_stop' },
  ))
  const events = await run({ provider: 'anthropic' })
  assert.deepEqual(events.map(e => e.type), ['started', 'tool', 'delta', 'delta', 'done'])
  assert.equal(requests.length, 2)
  assert.equal(requests[0].url, '/v1/messages')
  assert.equal(requests[0].headers['x-api-key'], 'fixture-only-credential')
  assert.equal(requests[0].headers.authorization, undefined)
  const messages = requests[1].body.messages
  assert.deepEqual(messages.map(m => m.role), ['user', 'assistant', 'user'])
  assert.equal(messages.at(-2).content[0].id, 'toolu_1')
  assert.equal(messages.at(-1).content[0].tool_use_id, 'toolu_1')
  assert.deepEqual(JSON.parse(messages.at(-1).content[0].content), sample)
})
