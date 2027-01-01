import type { AssistantMemory, Project } from '../../shared/model'
import { conversationRows } from '../assistant/historySearch'
import { memoryRevision } from '../assistant/memories'
import { needsReview } from '../assistant/memoryOrigin'
import { turnMemories } from '../assistant/turnMemories'
import { page, type Args } from '../mcp/access'
import type { Ask } from './approval'

function target(p: Project, args: Args) {
  const rows = conversationRows(p)
  const turn = args.turn === undefined ? rows.findLastIndex((m) => !m.busy && !m.error) + 1 : Number(args.turn)
  const m = rows[turn - 1]
  if (!m || m.busy || m.error) throw Error('请指定当前会话中已完成的一轮。')
  const revision = JSON.stringify([
    turn, m.id, m.memoryRefs, m.materialMemoryRefs, m.materialLabels, m.coverage, m.excludeFromHistory, memoryRevision(p),
  ])
  return { turn, m, revision }
}

// Reading counts never grants access to the corresponding identities. Resolve
// this one turn only after separate approval and return no attachment content.
export async function requestTurnMemories(
  p: Project,
  args: Args,
  options: {
    current: () => Project
    ask: Ask
    signal: AbortSignal
    origin: 'Vell 助手' | '外部 MCP 客户端'
    ref: (id: string) => string | undefined
  },
) {
  const { turn, m, revision } = target(p, args)
  const verify = () => {
    if (target(options.current(), args).revision !== revision)
      throw Error('对话或项目记忆已变化，请重新核对。')
  }
  verify()
  const approved = await options.ask(
    {
      projectId: p.id,
      project: p.name,
      origin: options.origin,
      title: '查看本轮记忆记录',
      description: '仅提供手动读完和自动发送的记忆编号及状态。不会发送问答、记忆正文或其他资料。',
      fields: [['当前会话', '第 ' + turn + ' 轮']],
      button: '允许本次查阅',
    },
    options.signal,
  )
  if (!approved) return { status: 'cancelled', message: '用户已取消，请勿重试。' }
  verify()
  const { automatic, manual } = turnMemories(p, m)
  const describe = (kind: 'manual' | 'automatic', item?: AssistantMemory) => {
    if (!item) return { kind, status: 'changed' }
    if (needsReview(p, item)) return { kind, status: 'review' }
    return { kind, status: 'current', memoryId: options.ref(item.id) }
  }
  const items = [
    ...Array.from(manual.values(), (item) => describe('manual', item)),
    ...automatic.map((item) => describe('automatic', item)),
  ]
  return { turn, ...page(items, args) }
}
