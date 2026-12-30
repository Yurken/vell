import type { Project } from '../../shared/model'
import type { Ask } from '../actions/approval'
import { safe } from '../actions/aliases'
import type { DesktopTool } from '../actions/desktop'
import { type Args, string, tool, validate } from '../mcp/access'
import { projectDirectory } from '../experiments/useExperimentDirectory'
import type { WorkspaceStore } from '../workspace/store'
import { imagesTooLarge, maxChatBytes, totalImageBytes } from '../assistant/useImagePaste'
import { currentImageTarget, currentThreads, panelState, stopWarning, switchPanel } from './session'

const titles = {
  workspace: '准备当前项目代码目录',
  open: '打开右栏 Codex',
  pasteImage: '粘贴图片到右栏草稿',
  status: '查看 Codex 会话状态',
  history: '读取 Codex 近期会话标题',
  resume: '恢复 Codex 对话',
  archive: '归档 Codex 对话',
  selection: '读取 Codex 选区',
  result: '读取 Codex 最后一次回复',
  stop: '结束 Codex 会话',
  useVell: '切换回 Vell 助手',
}

export const codexTool: DesktopTool = {
  ...tool(
    'codex',
    '切换右栏编程助手。pasteImage 请用户粘贴图片到当前 Vell 或 Codex 草稿，只返回添加数量，需用户手动发送。workspace 复用当前项目已关联的目录或准备项目 Code/Workspace，供 Codex、实验和 Git 共用。open 可附 prompt 交给用户预览，用于修改代码、运行实验或 Git 管理。用户核对后手动提交。status 查看会话，history 获取已加载的近期标题和 thread，resume 或 archive 配合 thread 恢复或归档。result 取当前对话最后一次完成的回复，selection 取用户选中的文字，stop 结束会话，useVell 切回 Vell。每次须确认。',
    {
      projectId: string,
      action: { type: 'string', enum: Object.keys(titles) },
      prompt: { ...string, minLength: 1, maxLength: 6000 },
      thread: { ...string, maxLength: 64 },
    },
    ['projectId', 'action'],
  ),
  title: '管理右栏 Codex',
  button: '确认',
}

export async function codexRequest(
  store: WorkspaceStore,
  p: Project,
  args: Args,
  origin: string,
  guard: () => void,
  ask: Ask,
  signal: AbortSignal,
) {
  validate(codexTool.inputSchema, args)
  if (args.projectId !== p.id) throw Error('项目未授权。')
  const action = args.action as keyof typeof titles
  const prompt = args.prompt as string | undefined
  if (
    prompt !== undefined &&
    (action !== 'open' || !prompt.trim() || /[\p{Cc}\p{Cf}]/u.test(prompt.replace(/[\n\r\t]/g, '')))
  )
    throw Error('仅打开 Codex 时可以附带纯文本草稿。')
  guard()
  const before = panelState(p.id)
  const { port } = before
  const changingThread = action === 'resume' || action === 'archive'
  if (changingThread !== !!args.thread) throw Error('恢复或归档时须指定 history 返回的 thread。')
  const target = action === 'pasteImage' ? currentImageTarget(p.id) : undefined
  const reservedBytes = target ? totalImageBytes(target.reserved) : 0
  if (action === 'pasteImage' && (!target || reservedBytes >= maxChatBytes))
    return {
      status: 'interactive',
      message: target ? '请先移除草稿中的部分图片。' : '请先打开右栏对话输入框。',
    }
  const library = action === 'history' || changingThread ? currentThreads(p.id) : undefined
  if ((action === 'history' || changingThread) && !library)
    return { status: 'interactive', message: '请先打开 Codex、关联目录并等到会话加载完成。' }
  const thread = library?.threads.find((t) => t.id === args.thread)
  if (changingThread && !thread) throw Error('此对话不在当前目录的已加载记录中。')
  const threads =
    action === 'history'
      ? library?.threads
          .slice(0, 50)
          .map((t) => ({ thread: t.id, title: safe(t.title).slice(0, 100), updated: t.updated }))
      : undefined
  const selected = action === 'selection' || action === 'result' ? safe(port?.[action]().trim() ?? '') : ''
  if (selected.length > 8000) throw Error('请将选区缩小至 8,000 字符以内。')
  const ending = action === 'stop' || action === 'useVell'
  const fields: [string, string][] = []
  if (prompt) fields.push(['待核对草稿', prompt])
  if (thread) fields.push(['对话', thread.title])
  if (threads?.length) fields.push(['将发送的标题', threads.map((t) => t.title).join('\n')])
  if (selected) fields.push([action === 'result' ? '将发送的回复' : '将发送的选区', selected])
  const accepted = await ask(
    {
      projectId: p.id,
      project: p.name,
      origin,
      title: titles[action],
      fields,
      reservedImages: target?.reserved,
      description: {
        pasteImage:
          '图片将添加到当前 ' +
          (before.mode === 'vell' ? 'Vell' : 'Codex') +
          ' 草稿，由你发送。请求方只能获知添加数量。',
        workspace:
          '优先使用已有的本机目录关联，未关联时在此项目创建 Code/Workspace。仅返回目录来源，不发送路径或文件。',
        open: '将本机右栏切换至 Codex。由你核对并提交草稿。不会自动执行命令。',
        status: '只返回右栏模式、是否有会话和待处理草稿。',
        history: '发送当前目录最多 50 条近期会话的标题、时间和标识，不含正文。',
        resume: '在右栏恢复所选对话。本次不会运行命令或向请求方发送正文。',
        archive: '从 Codex 近期会话中移除所选对话。',
        result: selected ? '仅把下列回复发送给请求方，请先核对隐私信息。' : '当前对话尚无可分享的完整回复。',
        selection: selected
          ? '仅把下列选中文字发给请求方。请核对其中的隐私信息。'
          : '尚未选择文字。只返回等待选择的状态。',
        stop: stopWarning,
        useVell: (port ? stopWarning : '') + '切回 Vell 并清除交接草稿。',
      }[action],
      button: target
        ? '添加到草稿'
        : selected
          ? action === 'result'
            ? '发送回复'
            : '发送选区'
          : ending
            ? '确认'
            : '允许一次',
      destructive: (ending && !!port) || action === 'archive',
    },
    signal,
  )
  if (!accepted) return { status: 'cancelled', message: '用户已取消，请勿重试。' }
  guard()
  if (panelState(p.id) !== before) throw Error('右栏状态已变化，请重新核对。')
  if (target) {
    if (target !== currentImageTarget(p.id)) throw Error('对话已变化，请重新粘贴图片。')
    if (typeof accepted !== 'object' || !('images' in accepted) || !accepted.images.length)
      throw Error('请在 Vell 中粘贴图片。')
    if (reservedBytes + totalImageBytes(accepted.images) > maxChatBytes) throw Error(imagesTooLarge)
    target.append(accepted.images)
    return { status: 'completed', mode: target.mode, added: accepted.images.length, sent: false }
  }
  if (action === 'workspace') {
    const dir = await projectDirectory(store, p.id, guard)
    if (!dir) return { status: 'interactive', message: '请在 Vell 桌面端检查当前项目目录。' }
    return { status: 'completed', source: dir.automatic ? 'project' : 'linked' }
  }
  if (library && library !== currentThreads(p.id)) throw Error('会话列表已变化，请重新核对。')
  if (threads) return { status: 'completed', threads }
  if (library && thread && changingThread) {
    const ok = await (action === 'archive' ? library.archive(thread) : library.open(thread))
    guard()
    if (!ok) throw Error('未能完成对话操作，请检查 Codex 右栏。')
    if (action === 'resume') await switchPanel(p.id, 'codex')
    return { status: 'completed', action }
  }
  if (action === 'open') {
    await switchPanel(p.id, 'codex', prompt ? { prompt, origin } : undefined)
    return {
      status: 'interactive',
      message:
        '右栏已打开。等待用户在 Codex 确认操作，尚未执行任务。完成后可用 result 获取回复或用 selection 读取用户选区。',
    }
  }
  if (action === 'selection' || action === 'result')
    return selected
      ? { status: 'completed', text: selected }
      : {
          status: 'interactive',
          message:
            action === 'result' ? '请等待用户完成 Codex 对话。' : '请用户在 Codex 对话选中要分享的文字。',
        }
  if (action === 'stop') await port?.stop()
  if (action === 'useVell') await switchPanel(p.id, 'vell')
  guard()
  const state = panelState(p.id)
  return { status: 'completed', mode: state.mode, sessionOpen: !!state.port, draftPending: !!state.draft }
}
