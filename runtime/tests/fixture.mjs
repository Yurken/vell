import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export const ids = { v: 1, projectId: 'paper', sessionId: 'trial', taskId: 'question-1', attempt: 1 }
export const sample = { number: 7, title: 'Example', text: 'The sample size is 32.' }

export function sse(response, ...events) {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const event of events) response.write('data: ' + JSON.stringify(event) + '\n\n')
  response.end('data: [DONE]\n\n')
}

export function chat(delta, finish_reason = null) {
  return { choices: [{ index: 0, delta, finish_reason }] }
}

export function call(name, args, id = 'call_1') {
  return chat({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, 'tool_calls')
}

export async function fixture(t, handler, native = process.env.VELL_NATIVE_TEST_BIN) {
  const requests = []
  let baseUrl
  if (handler) {
    const server = createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body) })
      handler(res, requests.length)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1'
    t.after(() => { server.close(); server.closeAllConnections() })
  }
  // Run the very same assertions against either the DSH reference or the
  // offline-only Rust test adapter. Neither adapter ships in the app.
  const child = spawn(native || process.execPath, native ? [] : [fileURLToPath(new URL('../dist/vell.mjs', import.meta.url))],
    { env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {} })
  t.after(() => child.kill())
  let stderr = ''
  child.stderr.on('data', chunk => { stderr += chunk.toString() })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const read = async () => {
    const { done, value } = await lines.next()
    assert.equal(done, false, 'runtime exited: ' + stderr)
    return JSON.parse(value)
  }
  assert.deepEqual(await read(), { v: 1, type: 'ready', tools: ['read_page', 'read_selected_pages', 'propose_draft', 'search_selected_papers', 'read_selected_page', 'inspect_selected_runs', 'propose_matrix_patch'] })
  function send(frame) { child.stdin.write(JSON.stringify({ ...ids, ...frame }) + '\n') }
  const events = []
  async function run(settings = {}, each = () => {}) {
    send({ type: 'start', provider: 'openai', model: 'test-chat', baseUrl, offline: true, page: sample,
      apiKey: 'fixture-only-credential', prompt: '帮我起草这段讨论。', ...settings })
    while (true) {
      const event = await read()
      assert.equal(event.seq, events.length + 1)
      for (const key in ids) assert.equal(event[key], ids[key])
      events.push(event)
      each(event)
      if (['done', 'error', 'cancelled'].includes(event.type)) break
    }
    assert.doesNotMatch(JSON.stringify(events) + stderr, /fixture-only-credential|internal_reasoning/)
    assert.equal(stderr, '')
    return events
  }
  return { child, requests, run, send, baseUrl }
}
