import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, chat, sse, call } from './fixture.mjs'
const corpus = {
  pages: [
    { paperId: 'P1', page: 2, label: 'A', text: 'control group' },
    { paperId: 'P2', page: 7, label: 'B', text: 'A longitudinal dataset.' },
  ],
  runs: [{ label: '试验', text: 'Sample run outcome' }],
}
test('explicit selection: search and inspect, no unrelated paper text or premature experiment output', async (t) => {
  const { requests, run } = await fixture(t, (res, i) => {
    if (i === 1) return sse(res, call('search_selected_papers', { query: 'DATASET' }))
    if (i === 2) return sse(res, call('read_selected_page', { paperId: 'P2', page: 7 }, 'r2'))
    if (i === 3) return sse(res, call('inspect_selected_runs', {}, 'r3'))
    sse(res, chat({ content: '完成' }, 'stop'))
  })
  const events = await run({ page: null, corpus })
  assert.equal(events.at(-1).type, 'done', JSON.stringify(events))
  assert.doesNotMatch(JSON.stringify(requests[0].body), /longitudinal|control group|Sample run outcome/)
  assert.deepEqual(
    events.filter((e) => e.type === 'tool').map((e) => e.pages),
    [[1], [1], undefined],
  )
  assert.deepEqual(JSON.parse(requests[2].body.messages.at(-1).content), corpus.pages[1])
  assert.doesNotMatch(JSON.stringify(requests[2].body), /control group|Sample run outcome/)
  assert.deepEqual(JSON.parse(requests[3].body.messages.at(-1).content), corpus.runs)
})
test('wrong page or extraneous path cannot read even a selected PDF', async (t) => {
  const { requests, run } = await fixture(t, (res, i) => {
    if (i === 1) return sse(res, call('read_selected_page', { paperId: 'P1', page: 7 }))
    if (i === 2) return sse(res, call('read_selected_page', { paperId: 'P2', page: 7, path: 'a' }, 'r2'))
    sse(res, chat({ content: '无权限' }, 'stop'))
  })
  const events = await run({ page: null, corpus })
  assert.equal(
    events.some((e) => e.type === 'tool'),
    false,
  )
  assert.doesNotMatch(JSON.stringify(requests), /longitudinal|control group|Sample run outcome/)
})
test('matrix proposals require a verbatim quote, only the selected matrix tool is advertised', async (t) => {
  const { requests, run } = await fixture(t, (res, i) => {
    if (i <= 2)
      return sse(
        res,
        call(
          'propose_matrix_patch',
          { code: 'E1', column: '方法', text: '对照研究', quote: i === 1 ? '猜测' : '对照研究' },
          'r' + i,
        ),
      )
    sse(res, chat({ content: '请核对' }, 'stop'))
  })
  const events = await run({ page: null, matrix: [{ code: 'E1', text: '采用对照研究。' }] })
  assert.deepEqual(
    requests[0].body.tools.map((t) => t.function.name),
    ['propose_matrix_patch'],
  )
  assert.deepEqual(
    events.filter((e) => e.type === 'tool').map((e) => e.row),
    ['E1｜方法｜对照研究｜对照研究'],
  )
})
test('scope cannot carry hidden history, duplicate grants or bypass text-only mode', async (t) => {
  for (const args of [
    { history: [{ role: 'user', content: 'earlier' }] },
    { tools: false },
    { corpus: { ...corpus, pages: [corpus.pages[0], corpus.pages[0]] } },
  ]) {
    const { requests, run } = await fixture(t, (res) => sse(res, chat({ content: 'unexpected' }, 'stop')))
    const events = await run({ page: null, corpus, ...args })
    assert.equal(events.at(-1).type, 'error')
    assert.equal(requests.length, 0)
  }
})
