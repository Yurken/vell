import type { MindMap, Project, Workspace } from '../../shared/model'
import { visualProposal, type MindMapInput } from '../assistant/visualProposal'
import { appearanceOf, layoutNames, presets } from '../mindmap/styles'
import { appendTopics, createMindMap, orderedMindNodes } from '../mindmap/maps'
import {
  extendMindDrawing,
  runMindDrawing,
  currentMindDrawing,
  priorMindRevision,
} from '../mindmap/mindDrawing'
import type { WriteTool } from '../mcp/domain/fields'
import type { Args } from '../mcp/access'
import type { WorkspaceStore } from '../workspace/store'
import type { Ask } from './approval'

type Context = {
  store: WorkspaceStore
  project: Project
  signal: AbortSignal
  guard: () => void
  ask: Ask
  origin: '外部 MCP 客户端' | 'Vell 助手'
}

export type MindChange = { target: MindMap; before?: MindMap }

// Use the existing project writer to validate and prepare the exact native
// document once, including its generated IDs, without publishing an edit.
export function prepareMindChange(data: Workspace, p: Project, writer: WriteTool, args: Args): MindChange {
  const before = p.mindMaps?.find((m) => m.id === args.mindMapId)
  const copy: Project = { ...p, mindMaps: before ? [structuredClone(before)] : [] }
  const result = writer.apply({ ...data, projects: [copy] }, args) as { mindMapId: string }
  const target = copy.mindMaps?.find((m) => m.id === result.mindMapId)
  if (!target) throw Error('导图内容无效。')
  return { target, before }
}

export function saveMindChange(p: Project, { target, before }: MindChange) {
  if (before) {
    const current = p.mindMaps?.find((m) => m.id === target.id)
    if (!current || JSON.stringify(current) !== JSON.stringify(before))
      throw Error('导图已变化，请重新核对。')
    p.mindMaps = p.mindMaps!.map((m) => (m.id === target.id ? target : m))
    priorMindRevision.set(target, before)
  } else {
    if (p.mindMaps?.some((m) => m.id === target.id)) throw Error('导图已保存。')
    p.mindMaps = [target, ...(p.mindMaps ?? [])]
  }
  p.mindMapId = target.id
  p.mindNodeId = target.nodes[0].id
  return { mindMapId: target.id, nodes: target.nodes.length, cursors: 1 }
}

function reviewFields({ before, target }: MindChange): [string, string][] {
  if (!before) {
    const outline = Array.from(orderedMindNodes(target), ({ node, depth }) => '  '.repeat(depth) + node.topic)
    return [
      ['导图大纲', outline.join('\n')],
      ['节点数', String(target.nodes.length)],
    ]
  }
  const fields: [string, string][] = [['思维导图', before.nodes[0].topic]]
  const previous = new Map(before.nodes.map((n) => [n.id, n]))
  const topics = new Map(target.nodes.map((n) => [n.id, n.topic]))
  for (const node of target.nodes) {
    const old = previous.get(node.id)
    const parent = node.parentId && topics.get(node.parentId)
    if (!old) fields.push(['新增分支', parent + ' → ' + node.topic])
    else {
      if (old.topic !== node.topic) fields.push(['改名', old.topic + ' → ' + node.topic])
      if (old.parentId !== node.parentId)
        fields.push(['移动分支', '将「' + node.topic + '」移到「' + parent + '」下'])
    }
    if ((old?.expanded !== false) !== (node.expanded !== false))
      fields.push([node.expanded === false ? '折叠分支' : '展开分支', node.topic])
    if (old?.content?.note !== node.content?.note)
      fields.push(['修改备注', '「' + node.topic + '」' + (node.content?.note || '清空备注')])
  }
  const appearance = appearanceOf(target)
  if (target.style !== before.style) fields.push(['风格', presets[appearance.style].name])
  if (target.layout !== before.layout) fields.push(['布局', layoutNames[appearance.layout]])
  return fields
}

export async function requestMindChange(ctx: Context, change: MindChange, speed: unknown) {
  const { project, origin, signal, ask, guard } = ctx
  guard()
  const accepted = await ask(
    {
      projectId: project.id,
      project: project.name,
      origin,
      title: change.before ? '修改思维导图' : '新建思维导图',
      description: change.before
        ? 'Vell 会在原图上逐步修改。绘制完成后保存，中途取消会保留原图。'
        : 'Vell 会从中心主题逐步添加分支，完成后保存为新导图。',
      fields: reviewFields(change),
      button: '开始绘制',
    },
    signal,
  )
  return !!accepted && !!(await playMindChange(ctx, change, speed))
}

function playMindChange(
  ctx: Context,
  change: MindChange,
  speed: unknown,
  pending = false,
  valid?: () => boolean,
) {
  const { store, project, signal, guard } = ctx
  const deadline = ctx.origin === '外部 MCP 客户端' ? Date.now() + 112000 : Infinity
  guard()
  return runMindDrawing({
    ...change,
    project,
    edit: (fn) => store.editProject(project.id, fn),
    signal,
    speed: Number(speed ?? 1),
    pending,
    active() {
      try {
        guard()
        if (
          currentMindDrawing()?.target.id === change.target.id &&
          store.get().data?.projects.find((p) => p.id === project.id)?.view !== 'mindmap'
        )
          return false
        return valid ? valid() : Date.now() < deadline
      } catch {
        return false
      }
    },
  })
}

type Feed = {
  projectId: string
  sessionId: Project['sessionId']
  input: MindMapInput
  target: MindMap
  next: number
  key?: string
  expires: number
  settled: boolean
  result: Promise<Args>
}

// Each session owns one unpublished map. Parent indices refer to all accepted
// rows, not to the current batch. Only the first request asks for permission.
export function mindStream(onCancel?: () => void) {
  let feed: Feed | undefined
  let busy = false
  async function send(args: Args, ctx: Context): Promise<Args> {
    const { store, project, signal, guard, ask, origin } = ctx
    const external = origin === '外部 MCP 客户端'
    guard()
    signal.throwIfAborted()
    if (args.part === 1 && feed?.settled && external) feed = undefined
    const last = args.last === true
    if (args.part === 32 && !last) throw Error('第 32 批必须为末批。')
    if (feed) {
      if (feed.projectId !== project.id || feed.sessionId !== project.sessionId || feed.key !== args.stream)
        throw Error('本轮导图未授权。')
      if (args.part !== feed.next) throw Error('请按顺序发送第 ' + feed.next + ' 批新增节点。')
      if (feed.settled || currentMindDrawing()?.target !== feed.target) {
        const result = await feed.result
        if (result.status === 'cancelled') return result
        throw Error('本轮导图已保存。')
      }
      if (Date.now() >= feed.expires) {
        currentMindDrawing()?.finish()
        return feed.result
      }
      if (args.title !== undefined && args.title !== feed.input.title) throw Error('不能更换中心主题。')
    } else if (args.part !== 1 || args.stream) throw Error('请从第 1 批开始绘制导图。')
    const nodes = args.nodes as MindMapInput['nodes']
    const v = visualProposal('propose_mindmap', {
      title: feed?.input.title ?? args.title,
      nodes: [...(feed?.input.nodes ?? []), ...nodes],
    })
    if (v?.kind !== 'mindmap' || (!last && v.input.nodes.length === 64))
      throw Error('请核对中心主题、父节点序号与节点总量，最多追加 64 个节点。')
    const input = v.input
    const target = feed ? { ...feed.target, nodes: [...feed.target.nodes] } : createMindMap(input.title)
    appendTopics(target, nodes)
    if (!feed) {
      const accepted = await ask(
        {
          projectId: project.id,
          project: project.name,
          origin,
          title: '实时绘制思维导图',
          description: '用一个光标逐批添加分支。完成后保存为新导图，可随时取消。',
          fields: [
            ['中心主题', input.title],
            ['首批节点', nodes.map((n) => n.topic).join('、')],
          ],
          button: '开始绘制',
        },
        signal,
      )
      if (!accepted) {
        onCancel?.()
        return { status: 'cancelled' }
      }
      guard()
      const f: Feed = {
        projectId: project.id,
        sessionId: project.sessionId,
        input,
        target,
        next: 2,
        key: external ? crypto.randomUUID() : undefined,
        expires: Date.now() + 112000,
        settled: false,
        result: Promise.resolve({ status: 'cancelled' }),
      }
      feed = f
      f.result = playMindChange(ctx, { target }, args.speed, !last, () => Date.now() < f.expires)
        .then(async (map): Promise<Args> => {
          if (!map || signal.aborted) {
            onCancel?.()
            return { status: 'cancelled' }
          }
          guard()
          let saved: Args | undefined
          store.editProject(project.id, (p) => {
            saved = saveMindChange(p, { target: map })
          })
          if (!saved || !(await store.flush())) throw Error('导图尚未保存，请在 Vell 核对。')
          return { ...saved, status: 'saved' }
        })
        .finally(() => {
          f.settled = true
        })
      void f.result.catch(() => {})
    } else {
      extendMindDrawing(feed.target, target, last)
      feed.input = input
      feed.target = target
      feed.next++
      feed.expires = Date.now() + 112000
    }
    if (last || currentMindDrawing()?.target !== target) return feed.result
    return {
      status: 'drawing',
      nextPart: feed.next,
      nodeCount: target.nodes.length,
      cursors: 1,
      ...(feed.key && { stream: feed.key }),
    }
  }
  return async (args: Args, ctx: Context) => {
    if (busy) throw Error('请等待上一批导图节点返回。')
    busy = true
    try {
      return await send(args, ctx)
    } finally {
      busy = false
    }
  }
}
