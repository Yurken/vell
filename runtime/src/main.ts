import { createInterface } from 'node:readline'
import { run } from './agent.ts'
import { type Emit, type Identity, identity, start, toolNames, UserError } from './protocol.ts'

interface Active { key: string, controller: AbortController }
let active: Active | undefined

function send(event: object) {
  process.stdout.write(JSON.stringify(event) + '\n')
}
function events(ids: Identity): Emit {
  let seq = 0
  return event => send({ ...ids, seq: ++seq, ...event })
}

async function receive(line: string) {
  let frame: unknown
  try {
    frame = JSON.parse(line)
  } catch { return }

  const result = identity.safeParse(frame)
  if (!result.success || !frame || typeof frame !== 'object' || !('type' in frame)) return
  const ids = result.data
  const key = JSON.stringify(ids)
  if (frame.type === 'cancel') {
    if (active?.key === key) active.controller.abort()
    return
  }
  if (frame.type !== 'start' || active?.key === key) return

  const emit = events(ids)
  if (Buffer.byteLength(line) > 1_048_576) return emit({ type: 'error', message: '请求超过 1 MiB，请缩小范围。' })
  if (active) return emit({ type: 'error', message: '请先停止当前任务。' })
  const request = start.safeParse(frame)
  if (!request.success) return emit({ type: 'error', message: '任务参数不完整或内容过长。' })
  const controller = new AbortController()
  active = { key, controller }
  emit({ type: 'started' })
  try {
    await run(request.data, event => { if (!controller.signal.aborted) emit(event) }, controller.signal)
    emit({ type: controller.signal.aborted ? 'cancelled' : 'done' })
  } catch (error) {
    if (controller.signal.aborted) emit({ type: 'cancelled' })
    else emit({ type: 'error', message: error instanceof UserError ? error.message : '模型任务未完成。' })
  } finally {
    active = undefined
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on('line', line => void receive(line))
input.once('close', () => active?.controller.abort())
send({ v: 1, type: 'ready', tools: toolNames })
