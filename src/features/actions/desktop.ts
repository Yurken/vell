import type { WorkspaceStore } from '../workspace/store'
import { openProjectFolder } from '../workspace/projectFolder'
import { checkAppUpdate } from '../preferences/appUpdates'
import { invoke } from '@tauri-apps/api/core'
import { newBlock, newDraft, type Project, type Workspace } from '../../shared/model'
import { string, tool, positive, validate, type Args, type Tool } from '../mcp/access'
import { actionSkills, type ToolId } from '../tools/catalog'
import { rules, type Rule } from '../experiments/metricMath'
import { resumable } from '../assistant/checkpoints'
import { conversationRows } from '../assistant/historySearch'
import { openPanel } from './approval'
import { acceptFiles } from '../assistant/chatFiles'
import { publicAddress } from '../web/address'
import { chunk } from '../assistant/projectTools'
import { screened } from '../assistant/projectRecords'
import { gitTools } from '../git/tools'
import { codexTool } from '../codex/tool'
import type { GitAction } from '../git/repository'
import { drawingFields } from '../plots/drawingSession'
import { mindSpeed, mindTopics } from '../mindmap/mindDrawing'
import { streamTool } from './streamDiagram'

export type DesktopTool = Tool & { title: string; button: string; accept?: string; git?: GitAction }
function desktop(
  name: string,
  title: string,
  description: string,
  button: string,
  fields: Args = {},
  required: string[] = [],
  accept?: string,
): DesktopTool {
  return {
    ...tool(name, description, { projectId: string, ...fields }, ['projectId', ...required]),
    title,
    button,
    accept,
  }
}
const query = { ...string, maxLength: 500 }
const bool = { type: 'boolean' }
const page = { offset: { type: 'integer', minimum: 0 }, limit: { ...positive, maximum: 20 } }
const sections = {
  type: 'array',
  minItems: 1,
  maxItems: 60,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['heading', 'text'],
    properties: { heading: { ...string, maxLength: 120 }, text: { ...string, maxLength: 3000 } },
  },
}
export const desktopTools: DesktopTool[] = [
  codexTool,
  streamTool,
  desktop(
    'stream_mindmap',
    '实时绘制思维导图',
    '用一个虚拟鼠标分批绘制可编辑导图。首批 part=1 提供中心主题 title 和第一组节点。之后按 nextPart 只追加新节点，每项 topic 为主题，parent=0 指中心，其他为之前所有批次及本批前序节点的全局序号，从 1 开始。累计最多 64 项。仅末批 last=true。返回 drawing 时继续，saved 才已保存，cancelled 时停止。',
    '开始绘制',
    {
      title: { ...string, maxLength: 100 },
      part: { ...positive, maximum: 32 },
      last: bool,
      nodes: mindTopics,
      speed: mindSpeed,
      stream: { ...string, maxLength: 64, description: '仅外部 MCP 客户端续绘时传回上一批返回的 stream。' },
    },
    ['part', 'nodes', 'last'],
  ),
  ...gitTools,
  desktop(
    'check_update',
    '检查 Vell 更新',
    '检查 GitHub 正式版，返回当前版本、最新版本、发布页、是否支持增量更新和预计下载字节数。open 为 true 时，有新版会打开「设置 → 关于」，由用户决定是否下载和安装。不会自动重启。',
    '检查更新',
    { open: bool },
  ),
  desktop(
    'resume_task',
    '继续未完成的任务',
    '按 vell_task_progress 返回的当前会话轮次继续未完成的任务。确认后按已有进度执行，已保存的操作不会重复提交。',
    '继续执行',
    { turn: positive },
    ['turn'],
  ),
  desktop(
    'switch_model',
    '切换模型',
    '由用户在 Vell 选择已保存的模型并确认。切换后继续当前对话，新模型会收到近期上下文。正在回复时，本轮正常结束后生效。可改选或撤销下轮模型。只返回状态。',
    '确认切换',
  ),
  desktop(
    'open_project_folder',
    '打开项目目录',
    '在本机文件管理器中打开当前项目。项目文件是原始数据，外部编辑在重新加载工作区后生效。仅返回目录类别、数量和状态。',
    '打开目录',
  ),
  desktop(
    'open_skill',
    '打开内置技能',
    '打开指定技能面板。适用于需要用户操作的步骤。选择文件、摘录、翻译或恢复等后续步骤由用户完成。',
    '打开',
    {
      skill: {
        type: 'string',
        enum: actionSkills.map((s) => s.id),
        description: actionSkills.map((s) => s.id + ' ' + s.name).join('、'),
      },
    },
    ['skill'],
  ),
  desktop(
    'read_temporary',
    '临时阅读文件',
    '仅由你选择文件，将提取的文字发送给本次请求方，不加入文献库。LaTeX .tex 和 BibTeX .bib 只读所选文件的源码。PDF 每次只读指定页（默认第 1 页），图片使用本机文字识别。',
    '允许读取并发送',
    { page: positive, offset: page.offset },
    [],
    acceptFiles,
  ),
  desktop(
    'read_web',
    '读取公开网页',
    '通过 Vell 读取公开 HTTPS 网址，提取正文和出处返回给请求方。网址按网页摘录规则移除跟踪参数。',
    '允许本次访问',
    { url: { ...string, maxLength: 2048 }, offset: page.offset },
    ['url'],
  ),
  desktop(
    'search_online',
    '联网检索',
    '把检索词发送给所选服务。Crossref 和 GitHub 返回检索结果，DBLP 和 Google Patents 在默认浏览器打开检索页。',
    '允许本次检索',
    { service: { type: 'string', enum: ['crossref', 'github', 'dblp', 'patent'] }, query, ...page },
    ['service', 'query'],
  ),
  desktop('search_venues', '查找刊会', '在当前项目的刊会目录中查找论文、引用数量和投稿记录。', '查找', {
    query,
    ...page,
  }),
  desktop(
    'summarize_metrics',
    '汇总实验指标',
    '对实际记录的实验结果按组统计。省略 metric 列出可用的指标与单位。',
    '汇总',
    {
      metric: query,
      unit: { type: 'string', maxLength: 100 },
      groupBy: query,
      rule: { type: 'string', enum: rules },
    },
  ),
  desktop(
    'generate_slides',
    '生成 PPT',
    '使用文稿生成 PowerPoint。也可直接提供 title 和 sections 生成演示文稿，不修改原文稿。',
    '生成并另存为',
    { draftId: string, title: query, sections },
  ),
  desktop(
    'compile_draft',
    '编译并预览 LaTeX',
    '使用本机 XeLaTeX 编译指定文稿（默认当前文稿），打开文稿并在右侧预览 PDF。仅返回编译状态和警告。',
    '编译并预览',
    { draftId: string },
  ),
  desktop(
    'export_word',
    '导出 Word',
    '将指定文稿（默认当前文稿）导出为 Word，含文稿中的插图和引用。',
    '导出',
    { draftId: string },
  ),
  desktop(
    'export_package',
    '导出研究资料',
    '生成当前项目 ZIP 资料包，包含文献书目、笔记、文稿和实验结果。originals 包含全文，reviews 包含标注与筛选，details 包含实验详情。',
    '导出',
    { originals: bool, reviews: bool, details: bool },
  ),
  desktop(
    'verify_package',
    '核对资料包',
    '在本机核验所选 ZIP 的清单及文件内容，仅返回各项状态的数量。',
    '核验',
    {},
    [],
    '.zip',
  ),
  desktop(
    'create_backup',
    '备份当前项目',
    '将本项目保存为未加密的 Vell 备份。包含原文、附件、代码、记忆和对话，文件只保存到你选择的位置。',
    '创建备份',
  ),
  desktop(
    'restore_backup',
    '预览恢复备份',
    '选择本机 Vell 备份并进入恢复预览，由你在预览中选择和确认恢复。不会把备份内容发给模型或客户端。',
    '查看恢复预览',
    {},
    [],
    '.vell',
  ),
  desktop(
    'export_visual',
    '导出绘图或导图',
    '提供 plotId 导出 SVG 或 300 DPI PNG，示意图也可用 png_canvas 按画布宽高导出 PNG。提供 mindMapId 导出 Markdown 导图。文件保存位置由你选择。',
    '导出',
    {
      plotId: string,
      mindMapId: string,
      format: { type: 'string', enum: ['svg', 'png', 'png_canvas', 'markdown'] },
    },
    ['format'],
  ),
  desktop(
    'trace_diagram',
    '描摹轮廓',
    '仅供用户明确要求本地描摹轮廓时使用，文字和连线都会转成不可改字、无连接关系的轮廓。禁止用于复刻架构图和重建可编辑组件。此时请通过对话附图用 propose_drawing 或按结构用 vell_draw_diagram。文件由用户选择，不接受路径。',
    '开始重绘',
    { title: { ...string, maxLength: 100 }, ...drawingFields },
  ),
  desktop(
    'replay_diagram',
    '回放绘制过程',
    '使用虚拟光标分区回放已有示意图，不写入图形。cursors 为 0 智能、1 单光标、2–8 多光标，speed 为 1、2、4 倍速。',
    '开始回放',
    { plotId: string, cursors: drawingFields.cursors, speed: { type: 'integer', enum: [1, 2, 4] } },
    ['plotId'],
  ),
  desktop(
    'list_visuals',
    '查看绘图与导图',
    '浏览当前项目的可编辑图形及节点编号。复杂画布可传 plotId 和 itemOffset 分页查看图元，按 nextItemOffset 续读。不传图片或文件路径。',
    '允许查看',
    {
      ...page,
      plotId: string,
      itemOffset: { type: 'integer', minimum: 0 },
      kind: { type: 'string', enum: ['plot', 'mindmap'] },
    },
  ),
]
export const localAnalysis = new Set(['vell_list_visuals', 'vell_search_venues', 'vell_summarize_metrics'])

function subset<T>(items: T[], a: Args) {
  const start = Number(a.offset ?? 0),
    end = start + Number(a.limit ?? 8)
  return { items: items.slice(start, end), total: items.length, nextOffset: end < items.length ? end : null }
}
function draftFor(p: Project, a: Args) {
  if (a.sections) {
    if (a.draftId || !a.title) throw Error('请给出标题和分节内容，或选择已有文稿。')
    const d = newDraft(String(a.title))
    d.blocks = (a.sections as { heading: string; text: string }[]).flatMap((s) => [
      newBlock(s.heading, true),
      newBlock(s.text),
    ])
    return d
  }
  const d = p.drafts.find((d) => d.id === (a.draftId ?? p.draftId))
  if (!d) throw Error('找不到文稿。')
  return a.title ? { ...d, title: String(a.title) } : d
}

async function online(a: Args, allowSearch: boolean, guard: () => void) {
  const q = String(a.query).trim()
  if (!q || screened(q) !== q) throw Error('检索词为空或疑似包含凭据。')
  if (a.service === 'crossref') {
    if (!allowSearch) throw Error('尚未在模型设置中允许 Crossref 检索。')
    const { queryCrossref } = await import('../library/useDiscovery')
    guard()
    return subset(
      (await queryCrossref(q)).map(({ title, authors, year, venue, doi, abstract }) => ({
        title,
        authors,
        year,
        venue,
        doi,
        abstract: abstract?.slice(0, 400),
      })),
      a,
    )
  }
  const { queryRepositories, openResource } = await import('../tools/useTools')
  if (a.service === 'github') {
    guard()
    const repos = await queryRepositories(q)
    return subset(
      repos.map((row) => ({ ...row, description: row.description.slice(0, 500) })),
      a,
    )
  }
  const { portal } = await import('../tools/shared')
  const { patentRecord } = await import('../tools/patent')
  const url = a.service === 'dblp' ? portal('venue', q) : (patentRecord(q)?.url ?? portal('patent', q))
  guard()
  await openResource(url)
  return { status: 'opened', url, message: '已打开网页，尚未读取检索结果。' }
}

export async function executeDesktop(
  store: WorkspaceStore,
  spec: DesktopTool,
  w: Workspace,
  p: Project,
  a: Args,
  file: File | undefined,
  guard: () => void,
  signal = new AbortController().signal,
) {
  validate(spec.inputSchema, a)
  if (p.id !== a.projectId || p.id !== w.active) throw Error('请先选中要操作的项目。')
  guard()
  switch (spec.name) {
    case 'vell_check_update': {
      const { status, currentVersion, latestVersion, releaseUrl, canInstall, fullBytes, deltaBytes } =
        await checkAppUpdate()
      guard()
      const info = {
        currentVersion, latestVersion, releaseUrl, canInstall,
        incremental: canInstall && !!deltaBytes,
        downloadBytes: canInstall ? (deltaBytes ?? fullBytes) : null,
        fullBytes: canInstall ? fullBytes : null,
      }
      if (status !== 'available' || !a.open) return { ...info, status }
      openPanel({ projectId: p.id, id: 'app-update' })
      return { ...info, status: 'interactive', message: '已请求打开更新页面，等待用户选择下载或安装。' }
    }
    case 'vell_resume_task': {
      const m = conversationRows(p)[Number(a.turn) - 1]
      if (!m || !resumable(p, m)) throw Error('该轮没有可恢复的操作。')
      return openPanel({ projectId: p.id, id: 'resume-task', messageId: m.id })
    }
    case 'vell_open_project_folder':
      return openProjectFolder(store, p.id, guard)
    case 'vell_open_skill':
      return openPanel({ projectId: p.id, id: a.skill as ToolId })
    case 'vell_restore_backup':
      if (!file || !/\.vell$/i.test(file.name)) throw Error('请选择 Vell 备份文件。')
      return openPanel({ projectId: p.id, id: 'backup', file })
    case 'vell_read_temporary': {
      if (!file) throw Error('请先选择文件。')
      const { readAttachment, readPdf } = await import('../assistant/chatFiles')
      const offset = Number(a.offset ?? 0)
      if (/\.pdf$/iu.test(file.name)) {
        const { readPage } = await import('../assistant/agentPdf')
        const bytes = await readPdf(file)
        guard()
        return readPage(bytes, Number(a.page ?? 1), offset, signal)
      }
      if (a.page) throw Error('只有 PDF 支持指定页码。')
      const item = await readAttachment(file, signal)
      return chunk(screened(item.text), offset)
    }
    case 'vell_read_web': {
      const url = publicAddress(String(a.url))
      if (!url) throw Error('请使用公开的 HTTPS 网址。')
      const { extractPage } = await import('../web/extractPage')
      guard()
      const html = await invoke<string>('read_public_page', { url })
      const { title, authors, year, doi, text, truncated } = extractPage(html, url)
      return { url, title, authors, year, doi, truncated, ...chunk(screened(text), Number(a.offset ?? 0)) }
    }
    case 'vell_search_online':
      return online(a, !!w.settings.allowSearch, guard)
    case 'vell_search_venues': {
      const { venueDirectory } = await import('../venues/directory')
      const q = String(a.query ?? '')
        .trim()
        .toLowerCase()
      return subset(
        venueDirectory(p)
          .filter((r) => r.venue.name.toLowerCase().includes(q))
          .map(({ venue, works, history, cited, included }) => ({
            name: venue.name,
            kind: venue.kind,
            works: works.length,
            submissions: history.length,
            cited,
            included,
          })),
        a,
      )
    }
    case 'vell_summarize_metrics': {
      const { metricOptions, summarize } = await import('../experiments/metricSummary')
      if (!a.metric)
        return {
          metrics: Array.from(metricOptions(p.runs), ([metric, units]) => ({ metric, units: [...units] })),
        }
      const options = {
        metric: String(a.metric),
        unit: String(a.unit ?? ''),
        groupBy: String(a.groupBy ?? 'none'),
        rule: (a.rule ?? '算术平均') as Rule,
        excluded: new Set<string>(),
      }
      const groups = summarize(p.runs, options)
      return {
        rule: options.rule,
        unit: options.unit,
        groups: groups.map(({ name, value, included, excluded, failures }) => ({
          name,
          value,
          included: included.length,
          excluded,
          failures,
        })),
      }
    }
    case 'vell_compile_draft': {
      const draft = draftFor(p, a)
      const { compileProof } = await import('../writing/useCompile')
      guard()
      const proof = await compileProof(p, draft, guard)
      // Opening another draft navigates the workspace. Commit that UI change only
      // after the caller has validated the original project snapshot one last time.
      return () => openPanel({ projectId: p.id, id: 'draft-preview', draftId: draft.id, proof })
    }
    case 'vell_export_visual': {
      const { exportVisual } = await import('./exportVisual')
      const saved = await exportVisual(p, a, guard)
      return { format: a.format, status: saved === false ? 'cancelled' : saved ? 'saved' : 'dialog_closed' }
    }
    case 'vell_list_visuals': {
      const { diagramInfo } = await import('../mcp/domain/visuals')
      const selected = (p.plots ?? []).filter((d) => !a.plotId || d.id === a.plotId)
      if (a.plotId && (!selected.length || a.kind === 'mindmap')) throw Error('找不到指定绘图。')
      if (a.itemOffset !== undefined && !a.plotId) throw Error('查看后续图元请指定 plotId。')
      const plots = selected.map((d) => ({
        plotId: d.id,
        name: d.name,
        kind: d.kind,
        ...(d.kind === 'diagram'
          ? diagramInfo(d, Number(a.itemOffset ?? 0))
          : { x: d.x, ys: d.ys, title: d.title }),
      }))
      const maps = (p.mindMaps ?? []).map((m) => {
        const ix = new Map(m.nodes.map((n, i) => [n.id, i + 1]))
        return {
          mindMapId: m.id,
          style: m.style,
          layout: m.layout,
          nodes: m.nodes.map((n, i) => ({
            node: i + 1,
            topic: n.topic,
            parent: n.parentId ? ix.get(n.parentId) : null,
          })),
        }
      })
      return subset(
        [...(a.kind === 'mindmap' ? [] : plots), ...(a.kind === 'plot' || a.plotId ? [] : maps)],
        a,
      )
    }
    case 'vell_create_backup': {
      const { manifest } = await import('../backup/shared')
      const { saveManifest } = await import('../backup/saveManifest')
      guard()
      const snapshot = { ...p, messages: p.messages.filter((m) => !m.busy) }
      return {
        status: (await saveManifest(manifest({ active: p.id, projects: [snapshot] })))
          ? 'saved'
          : 'cancelled',
      }
    }
    case 'vell_verify_package': {
      if (!file || !/\.zip$/i.test(file.name)) throw Error('请选择 ZIP 资料包。')
      const { verifyPackage } = await import('../tools/usePackageCheck')
      guard()
      const { files } = await verifyPackage(file, signal)
      const counts: Record<string, number> = {}
      for (const { status } of files) counts[status] = (counts[status] ?? 0) + 1
      return { total: files.length, counts }
    }
    case 'vell_export_word':
    case 'vell_generate_slides':
    case 'vell_export_package': {
      const { savePackage } = await import('../tools/packages')
      const format =
        spec.name === 'vell_export_package' ? 'zip' : spec.name === 'vell_generate_slides' ? 'pptx' : 'docx'
      const d = format === 'zip' ? undefined : draftFor(p, a)
      const data =
        format === 'zip'
          ? await (
              await import('../tools/exportProject')
            ).exportProject(p, {
              originals: a.originals === true,
              reviews: a.reviews === true,
              details: a.details === true,
            })
          : format === 'pptx'
            ? await (await import('../tools/slides')).slides(p, d!)
            : await (await import('../word/export')).exportWord(p, d!)
      guard()
      const saved = await savePackage(format, data, d?.title ?? p.name)
      return { format, status: saved === false ? 'cancelled' : saved ? 'saved' : 'dialog_closed' }
    }
    default:
      throw Error('没有该操作。')
  }
}
