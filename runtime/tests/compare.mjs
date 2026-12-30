import { fixture, call, sse, chat } from './fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const configs = [
  [
    'model-change',
    {
      modelChanged: true,
      history: [
        { role: 'user', content: '查阅论文' },
        { role: 'assistant', content: '已核对方法部分' },
      ],
    },
  ],
  [
    'page',
    {
      history: [
        { role: 'user', content: '问题' },
        { role: 'assistant', content: '收到' },
      ],
    },
    'read_page',
    {},
  ],
  ['draft', { page: null }, 'propose_draft', { text: '草案' }],
  [
    'pages',
    { page: null, corpus: { pages: [{ paperId: 'P1', page: 7, label: '文献', text: '样本量' }], runs: [] } },
    'read_selected_page',
    { paperId: 'P1', page: 7 },
  ],
  [
    'runs',
    { page: null, corpus: { pages: [], runs: [{ label: '实验', text: '结果' }] } },
    'inspect_selected_runs',
    {},
  ],
  [
    'matrix',
    { page: null, matrix: [{ code: 'E1', text: '对照实验' }] },
    'propose_matrix_patch',
    { code: 'E1', column: '方法', text: '对照', quote: '对照实验' },
  ],
  ['batch', {page:null,corpus:{pages:[{paperId:'P1',page:4,label:'文献',text:'方法'},{paperId:'P1',page:7,label:'文献',text:'验证'}],runs:[]}},'read_selected_pages',{offset:0,count:2}],
  ['disabled tools', { tools: false }],
  ['denied', {}, 'read_page', { path: 'elsewhere' }],
]
async function capture(provider, settings, name, args, native) {
  const clean = []
  try {
    const test = await fixture(
      { after: (f) => clean.push(f) },
      (res, i) => {
        const item = i === 1 && name
        if (provider === 'openai') return sse(res, item ? call(name, args) : chat({ content: 'OK' }, 'stop'))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify(
            provider === 'anthropic'
              ? {
                  type: 'message',
                  stop_reason: item ? 'tool_use' : 'end_turn',
                  content: [
                    item
                      ? { type: 'tool_use', id: 'call_1', name, input: args }
                      : { type: 'text', text: 'OK' },
                  ],
                }
              : {
                  object: 'response',
                  status: 'completed',
                  output: [
                    item
                      ? { type: 'function_call', call_id: 'call_1', name, arguments: JSON.stringify(args) }
                      : {
                          type: 'message',
                          role: 'assistant',
                          content: [{ type: 'output_text', text: 'OK' }],
                        },
                  ],
                },
          ),
        )
      },
      native,
    )
    const events = await test.run({ provider, ...settings })
    for (const e of events) delete e.proposalId
    assert.equal(events.at(-1).type, settings.tools === false ? 'error' : 'done',JSON.stringify(events))
    return { events, requests: test.requests.map(({ url, body }) => ({ url, body })) }
  } finally {
    for (const f of clean) f()
  }
}
const native = process.env.VELL_NATIVE_TEST_BIN
assert.ok(native, 'Run pnpm test:assistant-parity with the offline native test adapter.')
for (const provider of ['openai', 'responses', 'anthropic'])
  for (const [title, settings, name, args] of configs) {
    test(provider + ' ' + title + ' matches the reference request and event sequence', async () => {
      const original = await capture(provider, settings, name, args, null)
      const actual = await capture(provider, settings, name, args, native)
      assert.deepEqual(actual, original)
    })
  }
