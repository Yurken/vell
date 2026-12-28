import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, chat, call, sse } from './fixture.mjs'

const counts = events => events.filter(e => e.type === 'usage').map(e => e.usage)
const chatUsage = (prompt_tokens, completion_tokens) => ({ choices: [], usage: { prompt_tokens, completion_tokens } })

test('Chat streams the final usage after the last choice, aggregates tools and never double counts', { timeout: 5000 }, async t => {
  const { run, requests } = await fixture(t, (res, i) => {
    if (i === 1) return sse(res, call('read_page', {}), chatUsage(6, 2))
    sse(res, chat({ content: 'OK' }, 'stop'), chatUsage(9, 4), chatUsage(9, 4))
  })
  const events = await run()
  assert.deepEqual(counts(events), [{ calls: 1, input: 6, output: 2 }, { calls: 2, input: 15, output: 6 }])
  assert.equal(requests[0].body.stream_options.include_usage, true)
  assert.equal(events.at(-1).type, 'done')
})

test('Responses reads usage from response.completed without adding cached tokens twice', { timeout: 5000 }, async t => {
  const { run } = await fixture(t, res => sse(res,
    { type: 'response.output_text.delta', delta: 'OK' },
    { type: 'response.completed', response: {
      status: 'completed', output: [], usage: { input_tokens: 20, output_tokens: 8,
        input_tokens_details: { cached_tokens: 5 }, output_tokens_details: { reasoning_tokens: 2 } },
    } },
  ))
  const events = await run({ provider: 'responses' })
  assert.deepEqual(counts(events), [{ calls: 1, input: 20, output: 8 }])
})

test('Anthropic includes distinct input caches and final cumulative output, not message_start output twice', { timeout: 5000 }, async t => {
  const { run } = await fixture(t, res => sse(res,
    { type: 'message_start', message: { usage: { input_tokens: 10, cache_creation_input_tokens: 7, cache_read_input_tokens: 15, output_tokens: 1 } } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 11 } },
    { type: 'message_stop' },
  ))
  const events = await run({ provider: 'anthropic' })
  assert.deepEqual(counts(events), [{ calls: 1, input: 32, output: 11 }])
})

test('missing counts in a tool round are not inferred, reported zero remains zero', { timeout: 5000 }, async t => {
  const { run } = await fixture(t, (res, i) => i === 1 ? sse(res, call('read_page', {})) :
    sse(res, chat({ content: 'OK' }, 'stop'), chatUsage(0, -7)))
  assert.deepEqual(counts(await run()), [{ calls: 2, input: 0, partial: true }])
})

for (const provider of ['openai','anthropic','responses']) {
  test(provider + ' non-streaming usage uses only provider-reported values', { timeout: 5000 }, async t => {
    const { run } = await fixture(t, res => {
      const usage = {input_tokens:13, output_tokens:4}
      const text = 'OK'
      const item = {
        openai: {choices:[{message:{content:text},finish_reason:'stop'}],usage:{prompt_tokens:13,completion_tokens:4}},
        anthropic: {type:'message',stop_reason:'end_turn',content:[{type:'text',text}],usage},
        responses: {object:'response',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}],usage},
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(item[provider]))
    })
    assert.deepEqual(counts(await run({provider})), [{calls:1,input:13,output:4}])
  })
}
