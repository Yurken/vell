import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, chat, call, sse } from './fixture.mjs'

const native = { skip: !process.env.VELL_NATIVE_TEST_BIN, timeout: 10000 }

test(
  'native reads 64 selected pages in batches and preserves coverage across compaction',
  native,
  async (t) => {
    const pages = Array.from({ length: 64 }, (_, i) => ({
      paperId: 'P1',
      page: i + 1,
      label: '文章',
      text: '证据'.repeat(320),
    }))
    const { run, requests } = await fixture(t, (res, i) => {
      if (i <= 8) return sse(res, call('read_selected_pages', { offset: (i - 1) * 8, count: 8 }, 'id' + i))
      return sse(res, chat({ content: '完成' }, 'stop'))
    })
    const events = await run({ page: null, corpus: { pages, runs: [] }, contextWindow: 24576 })
    assert.equal(events.at(-1).type, 'done', JSON.stringify(events.at(-1)))
    assert.deepEqual(
      events.filter((e) => e.type === 'tool').flatMap((e) => e.pages),
      pages.map((_, i) => i),
    )
    assert.ok(events.some((e) => e.type === 'context' && e.pruned > 0))
    assert.equal(requests.length, 9)
    assert.equal(JSON.parse(requests.at(-1).body.messages.at(-1).content).pages.at(-1).page, 64)
  },
)

test(
  'native closes with no tools, detects repeated requests and does not re-read the page',
  native,
  async (t) => {
    const { run, requests } = await fixture(t, (res, i) =>
      i < 6 ? sse(res, call('read_page', {}, 'id' + i)) : sse(res, chat({ content: '收尾' }, 'stop')),
    )
    const events = await run()
    assert.equal(events.at(-1).type, 'done')
    assert.equal(events.filter((e) => e.type === 'tool').length, 1)
    assert.match(requests[3].body.messages.at(-1).content, /相同工具/)
    assert.ok(!requests.at(-1).body.tools)
    assert.match(requests.at(-1).body.messages[0].content, /工具预算/)
  },
)

test('temporary refusal only retries the unstarted model response', native, async (t) => {
  const { run, requests } = await fixture(t, (res, i) => {
    if (i === 1) return sse(res, call('propose_draft', { text: '内容' }))
    if (i === 2) {
      res.writeHead(429, { 'Retry-After': '0' })
      res.end('slow')
      return
    }
    sse(res, chat({ content: '完成' }, 'stop'))
  })
  const events = await run()
  assert.equal(events.at(-1).type, 'done')
  assert.equal(events.filter((e) => e.type === 'proposal').length, 1)
  assert.deepEqual(requests[1].body, requests[2].body)
})
