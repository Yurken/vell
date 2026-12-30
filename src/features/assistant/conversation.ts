import type { Message, Project, Workspace } from '../../shared/model'
import { currentTarget } from './checkpoints'
import { isIsolatedMessage } from './questionTransfer'

type Route = Pick<Message, 'provider' | 'model'> &
  Partial<Pick<Workspace['settings'], 'contextWindow' | 'baseUrl' | 'offline' | 'tools'>>
type Turn = Pick<Message, 'provider' | 'model' | 'question' | 'answer'>

// Conservative defaults for unknown routes. These are planning estimates, not provider usage.
export function contextWindow(route: Route) {
  if (
    route.contextWindow &&
    Number.isInteger(route.contextWindow) &&
    route.contextWindow >= 4096 &&
    route.contextWindow <= 2097152
  )
    return route.contextWindow
  return route.offline ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(route.baseUrl ?? '')
    ? 16384
    : 32768
}

export function currentContext(project: Project, route: Route, ready: boolean) {
  if (!ready) return
  const last = project.messages.findLast((m) => m.sessionId === project.sessionId && !m.unsent && m.context)
  const capacity = contextWindow(route)
  if (!last) return route.provider === 'codex' ? undefined : { used: 0, capacity }
  if (differentModel(last, route)) return
  // Codex reports its actual window, which can differ from the local planning estimate.
  if (route.provider !== 'codex' && last.context?.capacity !== capacity) return
  return last.context
}

export function estimateTokens(text: string) {
  let units = 0
  for (const c of text) units += c.charCodeAt(0) < 128 ? 1 : c.length * 3
  return Math.ceil(units / 3)
}

function clip(text: string, limit: number) {
  if (limit <= 0) return ''
  if (text.length <= limit) return text
  const start = Math.floor((limit - 1) * 0.7)
  return (
    text.slice(0, start).replace(/[\uD800-\uDBFF]$/, '') +
    '…' +
    text.slice(text.length - (limit - 1 - start)).replace(/^[\uDC00-\uDFFF]/, '')
  )
}

// Rebuild per-request aliases from local anchors. Never send file IDs, excerpts or user edits.
function papers(project: Project, m: Message) {
  const pages = new Map<string, Set<number>>()
  for (const s of m.source ? [m.source] : (m.materialSources ?? [])) {
    if (!pages.has(s.paperId)) pages.set(s.paperId, new Set())
    pages.get(s.paperId)!.add(s.page)
  }
  return [...pages]
    .map(([id, ns]) => {
      const index = project.papers.findIndex((p) => p.id === id)
      return index < 0
        ? '已移除，请勿沿用旧编号'
        : 'paper:' + (index + 1) + ' 第 ' + [...ns].sort((a, b) => a - b).join('、') + ' 页'
    })
    .join('\n')
}

function state(project: Project, m: Message, permit: boolean, limit: number) {
  const lines: string[] = []
  const refs = permit && papers(project, m)
  if (refs && limit === 0) lines.push(clip(refs, 240))
  else if (refs)
    lines.push('该轮查阅的文献（按本轮编号）\n' + clip(refs, Math.min(1500, Math.floor(limit / 3))))
  if (permit && m.receipts?.length)
    lines.push(
      '已执行的操作（修改前核对最新版本）\n' +
        m.receipts
          .slice(-5)
          .map(
            (r) =>
              r.action +
              ' · ' +
              (r.status === 'pending' ? 'unknown' : r.status) +
              currentTarget(project, r.target),
          )
          .join('、'),
    )
  if (permit && m.proposal)
    lines.push(
      '文稿建议 · ' + { pending: '待确认', declined: '已拒绝', applied: '已采纳' }[m.proposal.status],
    )
  for (const v of m.visuals ?? []) {
    const name = v.kind === 'diagram' ? '示意图' : '思维导图'
    const ref =
      permit && v.savedId
        ? currentTarget(project, { field: v.kind === 'diagram' ? 'plotId' : 'mindMapId', id: v.savedId })
        : ''
    const status = v.savedId ? '已保存，继续编辑前需授权查阅最新版本' + ref : '待确认'
    const detail = name + '草案（' + status + '）\n' + JSON.stringify(v.input)
    const count =
      'drawing' in v.input
        ? v.input.drawing.split('\n').length + ' 条绘图指令'
        : v.input.nodes.length + ' 个节点'
    const label = name + ' · ' + v.input.title + ' · ' + count + ' · ' + status
    // Do not cut a serialized graph halfway through a node.
    lines.push(detail.length + lines.join('\n').length + 1 <= limit ? detail : label)
  }
  return lines.join('\n')
}

export function eligibleMessages(p: Project, permitted?: ReadonlySet<string>) {
  return p.messages.filter(
    (m) =>
      m.sessionId === p.sessionId &&
      !m.busy &&
      !m.error &&
      !m.unsent &&
      (m.answer || m.visuals?.length) &&
      (!isIsolatedMessage(m) || permitted?.has(m.id)),
  )
}

function digest(p: Project, older: Message[], permitted: ReadonlySet<string> | undefined, limit: number) {
  const lines = [
    '【早期对话摘要 · ' + older.length + ' 轮，仅供参考】',
    '最初目标 · ' + clip(older[0].question, Math.min(160, Math.floor(limit / 4))),
  ]
  const remaining = () => limit - lines.join('\n').length - 1
  const source = older.findLast((m) => permitted?.has(m.id) && (m.source || m.materialSources?.length))
  const result = older.findLast((m) => m.visuals?.length || m.proposal || m.receipts?.length)
  if (source && remaining() > 80)
    lines.push('文献要点 · ' + clip(source.answer, Math.min(210, Math.floor(remaining() / 3))))
  // Keep explicit decisions and outstanding work even after unrelated intervening turns.
  for (const [label, match] of [
    ['用户要求', /保留|只用|不要|必须|改成|统一|仅限/],
    ['待办', /待办|未完成|还需|接下来|下一步/],
  ] as const) {
    if (remaining() < 90) break
    const m = older.findLast((row) => match.test(label === '用户要求' ? row.question : row.answer))
    if (!m) continue
    const text = (label === '用户要求' ? m.question : m.answer).split(/[。\n]/u).find((s) => match.test(s))
    if (text) lines.push(label + ' · ' + clip(text, Math.min(160, Math.floor(remaining() / 4))))
  }
  for (const m of new Set([source, result])) {
    if (!m || remaining() < 55) continue
    const info = state(p, m, !!permitted?.has(m.id), 0)
    if (info) lines.push(clip(info, Math.min(remaining(), 300)))
  }
  const recent: string[] = []
  let space = remaining()
  for (let i = older.length - 1; i >= 0 && space > 40; i--) {
    const m = older[i]
    const text =
      clip(m.question, Math.min(100, Math.floor(space / 3))) +
      ' → ' +
      clip(m.answer, Math.min(240, Math.floor(space * 0.6)))
    recent.unshift(text)
    space -= text.length + 1
  }
  return [...lines, ...recent].join('\n')
}

function differentModel(a: Pick<Message, 'provider' | 'model'>, b: Pick<Message, 'provider' | 'model'>) {
  return !!a.model && !!b.model && (a.model !== b.model || a.provider !== b.provider)
}
export function mixedModels(messages: Message[]) {
  const first = messages.find((m) => m.model)
  return !!first && messages.some((m) => differentModel(first, m))
}

export function conversationPlan(
  project: Project,
  route: Route = {},
  permitted?: ReadonlySet<string>,
  prompt = '',
  isolated = false,
  imageTokens = 0,
) {
  const capacity = contextWindow(route)
  const messages = isolated || project.assistantDraftOnly ? [] : eligibleMessages(project, permitted)
  const input = estimateTokens(prompt) + imageTokens
  // Reserve space for instructions, definitions, tool output and the model answer.
  const available = Math.max(
    0,
    Math.min(84000, Math.floor(capacity * 0.6) - input - (route.tools === false ? 300 : 1200)),
  )
  const turns: Turn[] = []
  let tokens = 0
  const reserve = messages.length > 1 ? Math.min(2600, Math.floor(available * 0.25)) : 0
  for (let i = messages.length - 1; i >= 0 && turns.length < 50; i--) {
    const m = messages[i]
    const left = available - tokens - 12
    if (left < 50) break
    if (turns.length && i && left <= reserve) break
    const limit = Math.min(60000, left - (i ? reserve : 0))
    const extra = state(project, m, !!permitted?.has(m.id), Math.floor(limit * 0.7))
    let question = clip(m.question, 60000)
    let answer = [clip(m.answer, 63000 - extra.length), extra].filter(Boolean).join('\n\n')
    if (estimateTokens(question) + estimateTokens(answer) > left - (i ? reserve : 0)) {
      if (turns.length) break
      question = clip(question, Math.floor(limit * 0.25))
      const room = limit - question.length - 2
      answer = [
        clip(m.answer, room - extra.length),
        extra.length > room ? clip(state(project, m, !!permitted?.has(m.id), 0), room) : extra,
      ]
        .filter(Boolean)
        .join('\n\n')
    }
    turns.unshift({ provider: m.provider, model: m.model, question, answer })
    tokens += 12 + estimateTokens(question) + estimateTokens(answer)
  }
  const summarized = messages.length - turns.length
  const last = turns.at(-1)
  const room = last ? Math.min(available - tokens - 2, 64000 - last.answer.length, 3200) : 0
  if (last && summarized && room >= 96) {
    const summary = digest(project, messages.slice(0, summarized), permitted, room)
    last.answer += '\n\n' + summary
    tokens += estimateTokens(summary) + 2
  }
  const history = turns.flatMap((m) => [
    { role: 'user', content: m.question },
    { role: 'assistant', content: m.answer },
  ])
  const request = last && differentModel(last, route) ? { history, modelChanged: true } : { history }
  const stats = {
    capacity,
    estimated: input + tokens,
    history: turns.length,
    summarized: room >= 96 ? summarized : 0,
  }
  return { turns, request, stats }
}

export function recentMessages(p: Project, permitted?: ReadonlySet<string>) {
  return conversationPlan(p, {}, permitted).turns
}
export function requestHistory(p: Project, route: Route, permitted?: ReadonlySet<string>) {
  return conversationPlan(p, route, permitted).request
}
export function historyFor(p: Project, permitted?: ReadonlySet<string>) {
  return requestHistory(p, {}, permitted).history
}
