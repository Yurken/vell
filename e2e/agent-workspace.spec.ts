import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { button, pastePictures, project, question, send, setup } from './assistantFixture'
import { fillNote } from './noteEditor'
import { openModelSettings } from './openModelSettings'
import { metadataPaper } from './metadataPaper'
import { texHost } from './texHost'
import { diagramReference } from './diagramReference'

type Request = {
  taskId: string
  model: string
  modelChanged?: boolean
  sessionId: string
  actionTools?: boolean
  visualTools?: boolean
  locationCount?: number
  prompt: string
  workspace?: { folderToken?: string; focus?: { paper: number; page: number } }
  history: { content: string }[]
}
type Result = {
  ok: boolean
  result: {
    mindMapId?: string
    plotId?: string
    nextPart?: number
    files?: { name: string }[]
    entries?: { title: string }[]
    drawing?: { outcome: string }
    status?: string
    latestVersion?: string
    noteId?: string
    translationId?: string
    actions?: string[][]
    items?: { id: string; plotId?: string }[]
    text?: string
    page?: number
  }
}

async function bridge(page: Page) {
  await page.evaluate(
    (pdf) => {
      const hooks = new Map<number, (event: unknown) => void>()
      const bindings = new Map<string, { token: string; name: string }>()
      let index = 0
      let receive: (value: Result) => void
      const calls: Request[] = []
      const results: Result[] = []
      const save = () => sessionStorage.setItem('agent', JSON.stringify({ calls, results }))
      Object.assign(window, {
        isTauri: true,
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
          transformCallback(fn: (event: unknown) => void) {
            hooks.set(++index, fn)
            return index
          },
          unregisterCallback(id: number) {
            hooks.delete(id)
          },
          async invoke(
            command: string,
            args: { request: Request; onEvent: { id: number }; projectId: string } & Result,
          ) {
            if (command.startsWith('plugin:event|')) return ++index
            if (command === 'assistant_folder') return bindings.get(args.projectId)
            if (command === 'check_app_update') {
              sessionStorage.setItem('checked-update', '1')
              return { status: 'available', currentVersion: '1.0.0', latestVersion: '1.1.0', canInstall: true,
                deltaBytes: 1048576, fullBytes: 8388608,
                notes: '只在本机显示的发布说明', releaseUrl: 'https://github.com/Yurken/vell/releases/tag/v1.1.0' }
            }
            if (command === 'bind_assistant_folder') {
              const folder = { token: crypto.randomUUID(), name: '实验资料' }
              bindings.set(args.projectId, folder)
              return folder
            }
            if (command === 'forget_assistant_folder') return bindings.delete(args.projectId)
            if (command === 'assistant_workspace_pdf')
              return Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0)).buffer
            if (command === 'assistant_workspace_reply') {
              results.push(args)
              save()
              receive(args)
              return
            }
            if (command === 'open_project_folder') {
              sessionStorage.setItem('folder', args.projectId)
              return { directories: ['Papers', 'Notes'], files: 2, conflicts: 0 }
            }
            if (command === 'export_text') {
              const { name, text } = args as unknown as { name: string; text: string }
              if (!name.endsWith('.svg') || !text.includes('<svg')) throw Error('不是可用的 SVG')
              sessionStorage.setItem('exported-svg', text)
              return true
            }
            if (command === 'export_package') {
              const data = args as unknown as Uint8Array
              if (data[0] === 137 && data[1] === 80) {
                const png = new DataView(data.buffer, data.byteOffset, data.byteLength)
                sessionStorage.setItem('exported-png', png.getUint32(16) + 'x' + png.getUint32(20))
                return true
              }
              if (data[0] !== 80 || data[1] !== 75 || data.length < 2000) throw Error('无效的 PPT')
              sessionStorage.setItem('ppt-size', String(data.length))
              return true
            }
            if (command === 'stop_assistant') {
              window.dispatchEvent(new Event('fixture-next-drawing'))
              return
            }
            if (command !== 'start_assistant') throw Error(command)
            const { request } = args
            calls.push(request)
            save()
            const cb = hooks.get(args.onEvent.id)!
            let seq = 0
            const emit = (e: object) => cb({ index: seq++, message: { ...request, ...e } })
            async function tool(name: string, params: object) {
              const id = crypto.randomUUID()
              const reply = await new Promise<Result>((resolve) => {
                receive = resolve
                emit({ type: 'workspace_call', id, name, arguments: params })
              })
              emit({ type: 'workspace_result', id, name, ok: reply.ok })
              return reply
            }
            emit({ type: 'started' })
            let text = '普通回复'
            if (request.actionTools && request.prompt.startsWith('任务恢复测试')) {
              emit({ type: 'context', used: 4800, pruned: 2 })
              const note = await tool('run_action', { name: 'vell_save_note', args: { text: '只记录一次' } })
              if (note.result.status === 'saved') {
                emit({ type: 'error', message: '模拟模型中断' })
                cb({ index: seq, end: true })
                return
              }
              if (note.result.status === 'already_saved' && request.prompt.includes('上次中断'))
                text = '已跳过重复保存'
            }
            if (request.actionTools && request.prompt === '查一下有哪些导图操作') {
              const list = await tool('list_actions', { module: '导图' })
              text = list.result.actions?.some((row) => row[0] === 'vell_create_mindmap')
                ? '可以生成导图'
                : '未找到导图'
            }
            const focus = request.workspace?.focus
            if (request.actionTools && focus && request.prompt === '在第一行下翻译原文') {
              const list = await tool('list_actions', { query: '原位翻译' })
              const name = list.result.actions?.find(([id]) => id === 'vell_save_line_translation')?.[0]
              if (!name) throw Error('未找到原位翻译')
              const paperId = 'paper:' + focus.paper
              const original = await tool('read_paper', { id: paperId, page: 1 })
              const quote = original.result.text?.split('\n')[0]
              const args = { source: { paperId, page: 1, quote }, language: '中文', text: '已定位的证据' }
              const unsafe = await tool('run_action', { name, args: { ...args, projectId: 'other' } })
              if (unsafe.ok) throw Error('工具越权')
              const saved = await tool('run_action', { name, args })
              const translationId = saved.result.translationId
              const read = await tool('run_action', { name: 'vell_list_line_translations', args: {} })
              if (translationId && read.result.items?.[0]?.id === translationId) {
                const hide = await tool('run_action', {
                  name: 'vell_set_line_translation',
                  args: { paperId, translationId, action: 'hide' },
                })
                if (hide.result.status === 'cancelled') text = '已插入译文，取消收起'
              }
            }
            if (request.actionTools && request.prompt === '切换到另一个模型') {
              const name = 'vell_switch_model'
              const catalog = await tool('list_actions', { name })
              if (!catalog.ok) throw Error('未找到切换工具')
              const unsafe = await tool('run_action', { name, args: { model: 'untrusted' } })
              if (unsafe.ok) throw Error('工具不能直接指定模型')
              const result = await tool('run_action', { name, args: {} })
              text = result.result.status === 'scheduled' ? '已安排切换' : '已取消切换'
            }
            if (request.actionTools && request.prompt === '检查软件更新') {
              const catalog = await tool('list_actions', { query: '增量更新' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_check_update')?.[0]
              if (!name) throw Error('未发现更新操作')
              for (const args of [{ projectId: 'other' }, { install: true }, { url: 'https://other.invalid' }, { delta: true }])
                if ((await tool('run_action', { name, args })).ok) throw Error('未拒绝越权更新')
              const reply = await tool('run_action', { name, args: { open: true } })
              text = reply.result.status === 'interactive' ? '可更新至 ' + reply.result.latestVersion : '已取消检查'
            }
            if (request.actionTools && request.prompt === '打开我的项目目录') {
              const name = 'vell_open_project_folder'
              await tool('list_actions', { name })
              const unsafe = await tool('run_action', { name, args: { path: '../' } })
              if (unsafe.ok) throw Error('越权参数未被拒绝')
              const result = await tool('run_action', { name, args: {} })
              text = result.result.status === 'opened' ? '项目目录已打开' : '已取消打开'
            }
            if (request.actionTools && request.prompt === '请仅描摹轮廓') {
              const catalog = await tool('list_actions', { query: '描摹轮廓' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_trace_diagram')?.[0]
              if (!name) throw Error('未找到描摹轮廓')
              for (const args of [{ path: 'private.png' }, { projectId: 'outside' }])
                if ((await tool('run_action', { name, args })).ok) throw Error('拒绝越权失败')
              const output = await tool('run_action', { name, args: { title: '重绘结果', cursors: 4 } })
              text = '已取消重绘'
              if (output.result.status === 'saved' && output.result.plotId) {
                const read = await tool('run_action', {
                  name: 'vell_list_visuals', args: { plotId: output.result.plotId },
                })
                const summary = JSON.stringify(read.result)
                if (summary.includes('outline') && !summary.includes('contours')) text = '已核对矢量图'
              }
            }
            if (request.actionTools && request.prompt === '单光标导图') {
              const catalog = await tool('list_actions', { module: '导图' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_stream_mindmap')?.[0]
              if (!name) throw Error('缺少导图工具')
              const args = {
                title: '阅读提纲',
                part: 1,
                last: false,
                nodes: [
                  { topic: '研究方法', parent: 0 },
                  { topic: '实验', parent: 0 },
                ],
              }
              if ((await tool('run_action', { name, args: { ...args, projectId: 'outside' } })).ok)
                throw Error('越权')
              const start = await tool('run_action', { name, args })
              text = '已取消绘制导图'
              if (start.result.status === 'drawing') {
                await new Promise<void>((resolve) =>
                  window.addEventListener('fixture-next-mind', () => resolve(), { once: true }),
                )
                const end = await tool('run_action', {
                  name,
                  args: {
                    part: start.result.nextPart,
                    last: true,
                    nodes: [
                      { topic: '注意力机制', parent: 1 },
                      { topic: '消融', parent: 2 },
                    ],
                  },
                })
                if (end.result.status === 'saved' && end.result.mindMapId) {
                  const read = await tool('run_action', {
                    name: 'vell_list_visuals',
                    args: { kind: 'mindmap' },
                  })
                  if (JSON.stringify(read.result).includes('注意力机制')) text = '导图已核对'
                } else {
                  if (end.result.status !== 'cancelled') throw Error('未返回取消状态')
                  const retry = await tool('run_action', {
                    name: 'vell_create_mindmap',
                    args: { title: args.title, nodes: args.nodes },
                  })
                  if (retry.ok) throw Error('取消后不应继续新建')
                }
              }
            }
            if (request.actionTools && request.prompt === '修订单光标导图') {
              const read = await tool('run_action', { name: 'vell_list_visuals', args: { kind: 'mindmap' } })
              if (!JSON.stringify(read.result).includes('研究方法')) throw Error('未找到要修改的导图')
              const result = await tool('run_action', {
                name: 'vell_edit_mindmap',
                args: {
                  mindMapId: 'mindmap:1',
                  changes: [
                    { node: 2, topic: '模型结构' },
                    { parent: 2, topic: '位置编码' },
                  ],
                },
              })
              if (result.result.status === 'saved') text = '已修改原图'
            }
            if (request.actionTools && request.prompt === '分批绘制') {
              const catalog = await tool('list_actions', { query: '实时绘图' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_stream_diagram')?.[0]
              if (!name) throw Error('缺少实时绘图工具')
              const args = {
                title: '模型',
                width: 1000,
                height: 600,
                part: 1,
                last: false,
                drawing: 'T 200 100 22 223344 b 输入',
              }
              if ((await tool('run_action', { name, args: { ...args, projectId: 'outside' } })).ok)
                throw Error('越权')
              const start = await tool('run_action', { name, args })
              text = '取消实时绘图'
              if (start.result.status === 'drawing') {
                const end = await tool('run_action', {
                  name,
                  args: {
                    part: start.result.nextPart,
                    last: true,
                    drawing: 'T 750 100 22 223344 b 输出\nA 223344 2 300 100 650 100',
                  },
                })
                if (end.result.status === 'saved' && end.result.plotId) {
                  const read = await tool('run_action', {
                    name: 'vell_list_visuals',
                    args: { plotId: end.result.plotId },
                  })
                  text = JSON.stringify(read.result).includes('输出') ? '实时绘图已核对' : '未找到结果'
                }
              }
            }
            if (request.actionTools && request.prompt === '多光标回放') {
              const list = await tool('run_action', { name: 'vell_list_visuals', args: { kind: 'plot' } })
              const plotId = list.result.items?.[0].plotId
              const replay = await tool('run_action', {
                name: 'vell_replay_diagram',
                args: { plotId, cursors: 3 },
              })
              text = replay.result.status === 'completed' ? '已完成回放' : '未完成回放'
            }
            if (request.actionTools && request.prompt === '多光标绘制和修订') {
              const catalog = await tool('list_actions', { query: '多光标' })
              if (!catalog.result.actions?.some(([id]) => id === 'vell_edit_diagram'))
                throw Error('未发现多光标绘制')
              const name = 'vell_create_diagram'
              const args = {
                title: '多路检索',
                cursors: 3,
                nodes: ['图像', '文本', '融合', '检索'],
                edges: [
                  { from: 1, to: 3 },
                  { from: 2, to: 3 },
                  { from: 3, to: 4 },
                ],
              }
              const unsafe = await tool('run_action', { name, args: { ...args, projectId: 'outside' } })
              if (unsafe.ok) throw Error('越权未被拒绝')
              const created = await tool('run_action', { name, args })
              const plotId = created.result.plotId
              text = '已取消绘制'
              if (created.result.drawing?.outcome === 'taken_over') {
                const denied = await tool('run_action', {
                  name: 'vell_edit_diagram',
                  args: { plotId, changes: [{ node: 1, label: '自动改写' }] },
                })
                if (denied.ok) throw Error('接管后仍在继续修改')
                text = '画布已交还'
              } else if (plotId) {
                const changed = await tool('run_action', {
                  name: 'vell_edit_diagram',
                  args: {
                    plotId,
                    cursors: 2,
                    changes: [
                      { node: 1, label: '视觉' },
                      { node: 2, label: '语言' },
                    ],
                  },
                })
                if (changed.result.status === 'saved') {
                  const read = await tool('run_action', { name: 'vell_list_visuals', args: { plotId } })
                  text = JSON.stringify(read.result).includes('视觉') ? '已核对新标签' : '未找到新标签'
                }
              }
            }
            if (request.actionTools && request.prompt === '画图并导出') {
              const figure = await tool('run_action', {
                name: 'vell_create_diagram',
                args: {
                  title: '论文框架',
                  nodes: ['时序查询', '子图推理'],
                  edges: [{ from: 1, to: 2 }],
                  canvasWidth: 720,
                  height: 960,
                },
              })
              const result = await tool('run_action', {
                name: 'vell_export_visual',
                args: { plotId: figure.result.plotId, format: 'svg' },
              })
              const png = await tool('run_action', {
                name: 'vell_export_visual',
                args: { plotId: figure.result.plotId, format: 'png_canvas' },
              })
              text =
                result.result.status === 'saved' && png.result.status === 'saved'
                  ? '已导出框架图'
                  : '未导出框架图'
            }
            if (request.actionTools && request.prompt === '编译当前 LaTeX 文稿') {
              const catalog = await tool('list_actions', { module: '写作', query: 'LaTeX' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_compile_draft')?.[0]
              if (!name) throw Error('找不到 LaTeX 编译')
              const outside = await tool('run_action', { name, args: { projectId: 'outside' } })
              if (outside.ok) throw Error('接受了未授权的项目')
              const source = await tool('run_action', { name: 'vell_export_draft', args: { format: 'tex' } })
              const files = await tool('run_action', { name: 'vell_export_draft', args: { format: 'files' } })
              const bib = await tool('run_action', { name: 'vell_export_draft', args: { format: 'bibliography' } })
              if (!files.result.files?.some((f) => f.name === 'refs.bib') || bib.result.entries?.[0]?.title !== 'Example')
                throw Error('未收到书目和文件列表')
              if (!source.result.text?.includes('测量 $x^2$。') || !source.result.text.includes('12pt') || source.result.text.includes('% vell:'))
                throw Error('未收到隔离的 LaTeX 源稿')
              const result = await tool('run_action', { name, args: {} })
              text = result.result.status === 'compiled' ? '文稿已编译' : '已取消编译'
            }
            if (request.actionTools && request.prompt === '做笔记并生成汇报') {
              const catalog = await tool('list_actions', {})
              const name = catalog.result.actions?.find(([id]) => id === 'vell_save_note')?.[0]
              const note = await tool('run_action', { name, args: { text: 'xERTE 通过时序注意力传播信息' } })
              text = '已取消记录'
              if (note.result.noteId) {
                const read = await tool('read_project', { id: note.result.noteId })
                const slides = await tool('run_action', {
                  name: 'vell_generate_slides',
                  args: { title: 'xERTE 汇报', sections: [{ heading: '核心方法', text: read.result.text }] },
                })
                text = slides.result.status === 'saved' ? '汇报已保存' : '未保存汇报'
              }
            }
            if (request.actionTools && request.prompt === '请我补一张图片') {
              const list = await tool('list_actions', { query: '粘贴图片' })
              const name = list.result.actions?.find(([id]) => id === 'vell_codex')?.[0]
              if (!name) throw Error('未找到粘贴图片操作')
              const result = await tool('run_action', { name, args: { action: 'pasteImage' } })
              text = result.result.status === 'completed' ? '已添加到下轮草稿' : '没有添加图片'
            }
            if (request.actionTools && request.prompt === '临时看一份文本') {
              const result = await tool('run_action', { name: 'vell_read_temporary', args: {} })
              text = result.result.text ?? '未读取'
            }
            if (focus && request.prompt === '看一下这个文献') {
              const id = 'paper:' + focus.paper
              await tool('read_paper', { id, page: 1 })
              const read = await tool('read_paper', { id, page: focus.page })
              if (read.ok) text = 'xERTE 通过时序子图和注意力对候选实体排序。'
            }
            if (request.visualTools && request.prompt.includes('原样复刻所附图片')) {
              if (request.actionTools || request.workspace) throw Error('贴图不应扩大项目权限')
              const frame = {
                title: '按图复刻',
                width: 800,
                height: 450,
                drawing: 'G encoder 20 20 450 350 10 111111 ffffff',
              }
              emit({ type: 'tool', name: 'propose_drawing', drawingPart: 1, visual: frame })
              await new Promise<void>((resolve) =>
                window.addEventListener('fixture-next-drawing', () => resolve(), { once: true }),
              )
              const heading = frame.drawing + '\nN heading 20 20 450 45 0 - 315590 24 ffffff b Encoder'
              if (request.prompt.includes('逐步')) {
                emit({
                  type: 'tool',
                  name: 'propose_drawing',
                  drawingPart: 2,
                  visual: { ...frame, drawing: heading },
                })
                await new Promise<void>((resolve) =>
                  window.addEventListener('fixture-next-drawing', () => resolve(), { once: true }),
                )
              }
              emit({
                type: 'tool',
                name: 'propose_drawing',
                visual: {
                  ...frame,
                  drawing: [
                    heading,
                    'G block 40 90 400 200 8 001122 ffffff',
                    'N input 80 150 130 60 8 112244 ffefee 20 111111 r Input',
                    'P chart bars 290 150 80 60 115599 20 80 55',
                    'T 325 238 18 222222 r Scores',
                    'N result 560 150 140 60 8 220011 eeeeff 20 111111 r Output',
                    'E input.R chart.L 223355 2',
                    'E chart.R result.L 223355 2',
                  ].join('\n'),
                },
              })
              await new Promise<void>((resolve) =>
                window.addEventListener('fixture-finish-drawing', () => resolve(), { once: true }),
              )
              text = ''
            }
            if (request.visualTools && request.prompt.includes('按参考图重绘')) {
              if (request.actionTools || request.workspace) throw Error('贴图不应扩大项目权限')
              const visual = JSON.parse(sessionStorage.getItem('test-drawing')!)
              emit({ type: 'tool', name: 'propose_drawing', visual })
              text = ''
            }
            if (request.visualTools && request.prompt === '用绘画画此文档核心图') {
              emit({
                type: 'tool',
                name: 'propose_diagram',
                visual: {
                  title: 'xERTE 核心图',
                  nodes: [
                    '查询',
                    '先验邻居采样',
                    '时间编码',
                    'TRGA',
                    '注意力剪枝',
                    '逆向表示更新',
                    '候选实体排序',
                  ],
                  edges: [
                    { from: 1, to: 2 },
                    { from: 1, to: 3 },
                    { from: 2, to: 4 },
                    { from: 3, to: 4 },
                    { from: 4, to: 5 },
                    { from: 5, to: 6 },
                    { from: 6, to: 7 },
                    { from: 5, to: 2, label: '下一步' },
                  ],
                },
              })
              text = ''
            }
            if (request.visualTools && request.prompt === '再整理成思维导图') {
              emit({
                type: 'tool',
                name: 'propose_mindmap',
                visual: {
                  title: 'xERTE 论文精读',
                  nodes: [
                    { parent: 0, topic: '任务' },
                    { parent: 1, topic: '未来链接预测' },
                    { parent: 0, topic: '方法' },
                    { parent: 3, topic: '逆向表示更新' },
                  ],
                },
              })
              text = '已整理任务和方法。'
            }
            if (focus && request.prompt === '这一页讲什么？') {
              const read = await tool('read_paper', { id: 'paper:' + focus.paper, page: focus.page })
              text = read.ok ? '已阅读第 ' + read.result.page + ' 页' : '没有查阅'
            }
            if (request.workspace && request.prompt === '整理我的项目') {
              const listed = await tool('list_project', { kind: 'note' })
              const id = listed.result.items?.[0]?.id
              text = id ? (await tool('read_project', { id })).result.text! : '没有查阅'
              if (listed.ok && request.workspace.folderToken) {
                await tool('list_files', {})
                const pdf = await tool('read_pdf_file', { path: 'papers/资料.pdf', page: 7 })
                if (pdf.ok) text += ' · 已核对第七页'
              }
            }
            if (request.locationCount && request.prompt.includes('解释这段原文')) {
              const rejected = await tool('read_location', { id: 'L2' })
              if (!rejected.ok) text = (await tool('read_location', { id: 'L1' })).result.text!
            }
            if (text) emit({ type: 'delta', text })
            emit({ type: 'done' })
            cb({ index: seq, end: true })
          },
        },
      })
    },
    readFileSync('docs/vell-research-plan.pdf', 'base64'),
  )
}

async function trace(page: Page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('agent')!)) as Promise<{
    calls: Request[]
    results: Result[]
  }>
}

async function readPreference(page: Page) {
  await button(page, '设置').click()
  return page.getByRole('checkbox', { name: '默认允许 Vell 助手读取项目文件' })
}

test('默认直接查阅当前项目和关联文件，关闭自动允许后立即询问并记住偏好', async ({ page }) => {
  await setup(page, true)
  await expect(await readPreference(page)).toBeChecked()
  await page.keyboard.press('Escape')
  await bridge(page)
  await button(page, '关联项目文件夹').click()
  await send(page, '整理我的项目')
  const exchange = page.locator('.exchange').last()
  await expect(exchange).toContainText('已核对第七页')
  await expect(page.getByRole('dialog', { name: '允许远端模型查阅项目？' })).toHaveCount(0)
  expect((await trace(page)).results.at(-1)?.result.page).toBe(7)
  await (await readPreference(page)).uncheck()
  await page.keyboard.press('Escape')
  await send(page, '整理我的项目')
  await expect(button(page, '拒绝')).toBeVisible()
  expect((await trace(page)).calls[1].history).toEqual([])
  await button(page, '拒绝').click()
  await expect(exchange).toContainText('没有查阅')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  const preference = await readPreference(page)
  await expect(preference).not.toBeChecked()
  await preference.check()
  await page.keyboard.press('Escape')
  await bridge(page)
  await button(page, '关联项目文件夹').click()
  await send(page, '整理我的项目')
  await expect(exchange).toContainText('已核对第七页')
})

test('关闭自动允许后每次对话只确认一次，关闭范围后隔离历史', async ({ page }) => {
  await setup(page, true)
  await (await readPreference(page)).uncheck()
  await page.keyboard.press('Escape')
  await page.locator('.start-list').getByText('新建笔记').click()
  await fillNote(page, '未附到问题的实验数值 89.73')
  await bridge(page)
  await button(page, '关联项目文件夹').click()
  const scope = button(page, '工作范围 · 当前项目 · 实验资料')
  await expect(scope).toBeEnabled()
  await send(page, '整理我的项目')
  const approval = page.getByRole('dialog', { name: '允许远端模型查阅项目？' })
  await expect(approval).toContainText('实验资料')
  await expect(approval).toContainText('mock.invalid')
  const first = await trace(page)
  expect(first.calls[0].workspace?.folderToken).toBeTruthy()
  expect(JSON.stringify(first)).not.toContain('89.73')
  await button(page, '本次会话允许').press('Enter')
  const exchange = page.locator('.exchange').last()
  await expect(exchange).toContainText('已核对第七页')
  await expect(exchange).toContainText('89.73')
  await exchange.getByText('工具记录 · 4').click()
  await expect(exchange.getByText(/读取文献 · papers/)).toBeVisible()
  const { results } = await trace(page)
  expect(results[3].result).toMatchObject({
    page: 7,
    text: expect.stringContaining('按需询问时间范围或筛选标准'),
  })
  const saved = await project(page)
  expect(JSON.stringify(saved)).not.toContain(first.calls[0].workspace!.folderToken)
  expect(saved.messages[0].excludeFromHistory).toBe(true)
  await send(page, '整理我的项目')
  await expect(page.locator('.exchange')).toHaveCount(2)
  await expect(exchange).toContainText('已核对第七页')
  expect((await trace(page)).calls[1].history.at(-1)?.content).toContain('89.73')
  await scope.press('Enter')
  await page.getByLabel('允许 Vell 查阅当前项目').uncheck()
  await page.keyboard.press('Escape')
  await send(page, '普通问题')
  await expect(exchange).toContainText('普通回复')
  const last = (await trace(page)).calls[2]
  expect(last.workspace).toBeUndefined()
  expect(last.actionTools).toBeUndefined()
  expect(last.history).toEqual([])
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(button(page, '工作范围 · 不查项目')).toBeVisible()
})

test('窄窗暗色下可拒绝读取，切换项目不沿用文件夹，返回可解除关联', async ({ page }) => {
  await setup(page, true)
  await button(page, '暗色').click()
  await (await readPreference(page)).press('Space')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 900, height: 630 })
  await bridge(page)
  await button(page, '关联项目文件夹').press('Enter')
  await send(page, '整理我的项目')
  await expect(button(page, '拒绝')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange')).toContainText('没有查阅')
  expect((await trace(page)).results[0].ok).toBe(false)
  await page.setViewportSize({ width: 1360, height: 820 })
  await page.locator('#left .proj').click()
  await page.getByLabel('项目名称').fill('另一项目')
  const dialog = page.getByRole('dialog', { name: '项目', exact: true })
  await dialog.getByRole('button', { name: '新建项目' }).click()
  await expect(button(page, '工作范围 · 当前项目')).toBeEnabled()
  await page.locator('#left .proj').click()
  await dialog.getByRole('button', { name: '我的研究', exact: true }).click()
  await button(page, '工作范围 · 当前项目 · 实验资料').click()
  await button(page, '解除文件夹关联').press('Enter')
  await expect(page.getByRole('dialog')).toContainText('未关联项目文件夹')
  await page.keyboard.press('Escape')
  await expect(button(page, '关联项目文件夹')).toBeVisible()
})

test('助手发现原位翻译、核对原文和写入结果，在同一轮用译文编号继续操作并尊重取消', async ({ page }) => {
  await setup(page)
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(metadataPaper('article.pdf', 'v1'))
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  await bridge(page)
  await send(page, '在第一行下翻译原文')
  const save = page.getByRole('dialog', { name: '保存 PDF 原位翻译' })
  await expect(save).toContainText('Anchored evidence v1')
  await save.getByText('确认执行').click()
  await page.getByRole('dialog', { name: '管理 PDF 原位译文' }).getByText('取消').click()
  await expect(page.locator('.exchange')).toContainText('已插入译文，取消收起')
  await expect(page.locator('.rd-line-text')).toHaveText('已定位的证据')
  const { results } = await trace(page)
  expect(results[2].ok).toBe(false)
  expect(results[3].result).toMatchObject({ status: 'saved', translationId: 'translation:1' })
  expect(results.at(-1)?.result.status).toBe('cancelled')
})

test('阅读器中直接提问会带上文献编号和当前位置，模型可自行按页查阅', async ({ page }) => {
  await setup(page)
  await page.getByText(/打开示例文献/).click()
  const input = page.getByLabel('页码', { exact: true })
  await input.fill('7')
  await input.press('Enter')
  const words = '按需询问时间范围或筛选标准'
  await expect(page.locator('.rd-text span').filter({ hasText: words }).first()).toBeVisible()
  await expect(page.locator('#right .composer input[type="checkbox"]')).toHaveCount(0)
  await expect(button(page, '发送预览')).toHaveCount(0)
  await expect(button(page, '工作范围 · 当前项目')).toBeVisible()
  await bridge(page)
  await send(page, '这一页讲什么？')
  await expect(page.locator('.exchange')).toContainText('已阅读第 7 页')
  const { calls, results } = await trace(page)
  expect(calls[0].workspace).toEqual({ focus: { paper: 1, page: 7 } })
  expect(JSON.stringify(calls[0])).not.toContain(words)
  expect(results[0].result.text).toContain(words)
  await expect(page.locator('#right .cite')).toContainText('第 7 页')
})

test('论文选区只传定位，工具无法扩大范围到相邻文字或整个项目', async ({ page }) => {
  await setup(page)
  await page.getByText(/打开示例文献/).click()
  await page.getByLabel('页码', { exact: true }).fill('7')
  await page.getByLabel('页码', { exact: true }).press('Enter')
  const words = '按需询问时间范围或筛选标准，'
  const span = page.locator('.rd-text span').filter({ hasText: words }).first()
  await bridge(page)
  await question(page).fill('保留未执行的任务')
  await span.selectText()
  await page.locator('.rd-popup').getByText('解读选区').click()
  await expect(question(page)).toHaveValue('保留未执行的任务')
  await expect(page.locator('.exchange')).toContainText(words)
  const { calls, results } = await trace(page)
  expect(JSON.stringify(calls[0])).not.toContain(words)
  expect(calls[0].workspace).toBeUndefined()
  expect(calls[0].actionTools).toBeUndefined()
  expect(JSON.parse(calls[0].prompt.split('\n').at(-1)!)).toMatchObject([
    { id: 'L1', page: 7, selection: true },
  ])
  expect(results[0].ok).toBe(false)
  expect(results[1].result.text).toBe(await span.textContent())
  await expect(page.locator('#right .cite')).toContainText('第 7 页')
})

test('换模型后重新核对手动读取权限，授权前不发送项目相关上下文', async ({ page }) => {
  await setup(page, true)
  await openModelSettings(page)
  await page.getByLabel('模型', { exact: true }).fill('first')
  await button(page, '保存设置').click()
  await (await readPreference(page)).uncheck()
  await page.keyboard.press('Escape')
  await page.locator('.start-list').getByText('新建笔记').click()
  await fillNote(page, '仅在授权后可见的数值 89.73')
  await bridge(page)
  await send(page, '整理我的项目')
  await button(page, '本次会话允许').click()
  await expect(page.locator('.exchange')).toContainText('89.73')
  await page.getByRole('combobox', { name: '切换模型' }).selectOption({ label: 'local-test' })
  await send(page, '普通问题')
  await expect(button(page, '拒绝')).toBeVisible()
  expect((await trace(page)).calls).toHaveLength(1)
  await button(page, '拒绝').click()
  await expect(page.locator('.exchange').last()).toContainText('普通回复')
  const denied = (await trace(page)).calls[1]
  expect(denied.workspace).toBeUndefined()
  expect(denied.history).toEqual([])
  await send(page, '接着说')
  await button(page, '本次会话允许').click()
  await expect(page.locator('.exchange').last()).toContainText('普通回复')
  const { calls } = await trace(page)
  expect(calls[2].sessionId).toBe(calls[0].sessionId)
  expect(calls[2].history[1].content).toContain('89.73')
})

test('跨模型和模块追问沿用文献，确认后新建可编辑的画布和导图，新会话不带旧内容', async ({ page }) => {
  await setup(page)
  await openModelSettings(page)
  await page.getByLabel('模型', { exact: true }).fill('paper-reader')
  await button(page, '保存设置').click()
  await page.getByText(/打开示例文献/).click()
  const number = page.getByLabel('页码', { exact: true })
  await number.fill('7')
  await number.press('Enter')
  await expect(
    page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准' }).first(),
  ).toBeVisible()
  await bridge(page)
  await send(page, '看一下这个文献')
  await expect(page.locator('.exchange')).toContainText('xERTE 通过时序子图')
  await page.getByRole('combobox', { name: '切换模型' }).selectOption({ label: '本地 · local-test' })
  await page.locator('#left').getByRole('button', { name: '绘图', exact: true }).click()
  await expect(page.getByLabel('绘图画布', { exact: true })).toBeVisible()
  await send(page, '用绘画画此文档核心图')
  const preview = page.getByRole('button', { name: /预览示意图/ })
  await expect(preview).toBeVisible()
  const [first, second] = (await trace(page)).calls
  expect(first.model).toBe('paper-reader')
  expect(second.model).toBe('local-test')
  expect(second.modelChanged).toBe(true)
  expect(second.sessionId).toBe(first.sessionId)
  expect(second.workspace?.focus).toBeUndefined()
  expect(second.history).toHaveLength(2)
  expect(second.history[1].content).toContain('xERTE 通过时序子图')
  expect(second.history[1].content).toContain('paper:1 第 1、7 页')
  expect(JSON.stringify(second)).not.toContain('按需询问时间范围或筛选标准')
  await preview.click()
  const dialog = page.getByRole('dialog', { name: '预览示意图' })
  await expect(dialog.getByRole('img', { name: 'xERTE 核心图' })).toContainText('注意力剪枝')
  await page.keyboard.press('Escape')
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await preview.press('Enter')
  await button(page, '新建画布并打开').press('Enter')
  await expect(button(page, '模块 · 先验邻居采样')).toBeVisible()
  await expect(page.locator('.diagram-overlay [data-edge]')).toHaveCount(8)
  await button(page, '模块 · TRGA').dblclick()
  await page.getByLabel('元素文字').fill('用户修订')
  await page.getByLabel('元素文字').press('Tab')
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 900, height: 650 })
  await send(page, '再整理成思维导图')
  await page.getByRole('button', { name: /预览思维导图/ }).press('Enter')
  const third = (await trace(page)).calls[2]
  expect(third.modelChanged).toBeUndefined()
  expect(third.history.at(-1)?.content).toContain('先验邻居采样')
  expect(JSON.stringify(third)).not.toContain('用户修订')
  await expect(page.getByRole('dialog').locator('.me-tpc')).toHaveCount(5)
  await page.getByText('导图大纲 · 5 个节点').click()
  await expect(page.getByRole('dialog').locator('details')).toContainText('逆向表示更新')
  await button(page, '新建导图并打开').click()
  await expect(page.locator('.me-tpc')).toHaveCount(5)
  await expect(page.locator('.me-tpc.selected .text')).toHaveText('xERTE 论文精读')
  await page.setViewportSize({ width: 1440, height: 900 })
  const back = page.locator('.top').getByRole('button', { name: '后退', exact: true })
  await back.click()
  await expect(button(page, '模块 · 用户修订')).toBeVisible()
  await page
    .getByRole('navigation', { name: '最近', exact: true })
    .getByRole('button', { name: /打开文献 · Vell 科研工作区/ })
    .click()
  await expect(number).toHaveValue('7')
  await page
    .locator('.exchange')
    .getByRole('button', { name: /打开思维导图/ })
    .click()
  await expect(page.locator('.me-tpc')).toHaveCount(5)
  await back.click()
  await expect(number).toHaveValue('7')
  await page.getByRole('button', { name: /打开示意图/ }).click()
  await expect(button(page, '模块 · 用户修订')).toBeVisible()
  expect((await project(page)).plots).toHaveLength(1)
  await button(page, '新会话').click()
  await send(page, '重新开始')
  await expect(page.locator('.exchange')).toContainText('普通回复')
  expect((await trace(page)).calls.at(-1)?.history).toEqual([])
  await project(page)
  await page.reload()
  await expect(button(page, '模块 · 用户修订')).toBeVisible()
  await button(page, '任务记录').click()
  await page.getByLabel('查找任务').fill('xERTE 论文精读')
  await page.getByRole('dialog').getByText('看一下这个文献', { exact: true }).click()
  await page
    .locator('.exchange')
    .getByRole('button', { name: /打开思维导图/ })
    .click()
  await expect(page.locator('.me-tpc')).toHaveCount(5)
  await button(page, '返回当前会话').click()
  await expect(page.locator('.exchange')).toContainText('重新开始')
})

test('助手发现 LaTeX 导出和编译，拒绝越权，取消不编译，确认只打开一次本机预览', async ({ page }) => {
  await setup(page, true)
  await page.locator('#left').getByText('写作', { exact: true }).click()
  await page.getByLabel('段落正文').fill('测量 $x^2$。')
  await button(page, '编辑 LaTeX 源码').click()
  const source = page.getByLabel('LaTeX 源码', { exact: true })
  await source.fill((await source.inputValue()).replace('UTF8,', 'UTF8,12pt,'))
  const toggle = button(page, '文件和参考文献')
  await toggle.click()
  await page.getByLabel('添加 LaTeX 文件', { exact: true }).setInputFiles({
    name: 'refs.bib', mimeType: 'text/plain', buffer: Buffer.from('@article{a,title={Example}}'),
  })
  await expect(page.getByLabel('refs.bib 源码', { exact: true })).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await button(page, 'main.tex').click()
  await bridge(page)
  const count = await texHost(page)
  const dialog = page.getByRole('dialog', { name: '编译并预览 LaTeX' })
  const exchange = page.locator('.exchange').last()
  await send(page, '编译当前 LaTeX 文稿')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(exchange).toContainText('已取消编译')
  expect(await count()).toBe(0)
  await send(page, '编译当前 LaTeX 文稿')
  await dialog.getByRole('button', { name: '编译并预览' }).click()
  const preview = page.getByRole('region', { name: 'LaTeX 编译预览' })
  await expect(preview.getByLabel('排版稿第 1 页')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(source).toBeEditable()
  await button(page, '关闭预览').click()
  await expect(exchange).toContainText('文稿已编译')
  expect(await count()).toBe(1)
  expect(JSON.stringify((await trace(page)).results.at(-1))).not.toContain('test-local-proof')
})

test('助手发现操作，取消不写入，重新请求可读取刚保存的笔记并生成 PPT', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  const exchange = page.locator('.exchange').last()
  await send(page, '做笔记并生成汇报')
  const confirm = page.getByRole('dialog', { name: '保存笔记' })
  await expect(confirm).toContainText('xERTE 通过时序注意力传播信息')
  await expect(confirm.getByRole('button', { name: '取消' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(exchange).toContainText('已取消记录')
  expect((await project(page)).notes).toHaveLength(0)
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 900, height: 630 })
  await send(page, '做笔记并生成汇报')
  await confirm.getByRole('button', { name: '确认执行' }).press('Enter')
  const ppt = page.getByRole('dialog', { name: '生成 PPT' })
  await expect(ppt).toContainText('xERTE 通过时序注意力传播信息')
  await ppt.getByRole('button', { name: '生成并另存为' }).click()
  await expect(exchange).toContainText('汇报已保存')
  expect(await page.evaluate(() => Number(sessionStorage.getItem('ppt-size')))).toBeGreaterThan(2000)
  await page.setViewportSize({ width: 1360, height: 820 })
  expect((await project(page)).notes[0].text).toContain('时序注意力')
  const { calls, results } = await trace(page)
  expect(calls[0].actionTools).toBe(true)
  expect(results[1].result.status).toBe('cancelled')
  expect(results.at(-1)?.result.status).toBe('saved')
})

test('Vell 请求粘贴图片须用户确认，当前任务只收到添加结果', async ({ page }) => {
  await setup(page)
  await bridge(page)
  const dialog = page.getByRole('dialog', { name: '粘贴图片到右栏草稿' })
  const target = dialog.getByLabel('粘贴图片', { exact: true })
  const add = dialog.getByRole('button', { name: '添加到草稿' })
  await send(page, '请我补一张图片')
  await expect(add).toBeDisabled()
  await pastePictures(target)
  await expect(add).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('没有添加图片')
  await expect(page.locator('.composer .chat-images')).toHaveCount(0)
  await send(page, '请我补一张图片')
  await pastePictures(target, 6)
  await add.click()
  await expect(page.locator('.exchange').last()).toContainText('已添加到下轮草稿')
  await expect(page.locator('.composer .chat-images img')).toHaveCount(6)
  const log = await trace(page)
  expect(log.calls).toHaveLength(2)
  expect(log.results.at(-1)?.result).toEqual({ status: 'completed', mode: 'vell', added: 6, sent: false })
  expect(JSON.stringify(log)).not.toContain('data:image/')
})

test('临时文件只允许用户选择，读取内容不带入下一次请求', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await send(page, '临时看一份文本')
  const dialog = page.getByRole('dialog', { name: '临时阅读文件' })
  const allow = dialog.getByRole('button', { name: '允许读取并发送' })
  await expect(allow).toBeDisabled()
  await dialog.getByLabel('选择本机文件').setInputFiles({
    name: 'private-input.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('临时文本 34651'),
  })
  await allow.click()
  await expect(page.locator('.exchange').last()).toContainText('临时文本 34651')
  await send(page, '普通问题')
  await expect(page.locator('.exchange').last()).toContainText('普通回复')
  const { calls, results } = await trace(page)
  expect(calls[1].history).toEqual([])
  expect(JSON.stringify(results)).not.toContain('private-input.txt')
})

test('无需打开编辑器即可创建并导出刚生成的示意图', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await send(page, '画图并导出')
  await button(page, '立即完成').click()
  const dialog = page.getByRole('dialog', { name: '导出绘图或导图' })
  await expect(dialog).toContainText('论文框架')
  await dialog.getByRole('button', { name: '导出' }).click()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('exported-svg'))).toContain('子图推理')
  await dialog.getByRole('button', { name: '导出' }).click()
  await expect(page.locator('.exchange').last()).toContainText('已导出框架图')
  expect(await page.evaluate(() => sessionStorage.getItem('exported-png'))).toBe('720x960')
  expect((await project(page)).plots).toHaveLength(1)
})

test('内置助手发起切换时由用户选择模型，回复正常结束后才切换', async ({ page }) => {
  await setup(page, true)
  await openModelSettings(page)
  await page.getByLabel('模型', { exact: true }).fill('other')
  await button(page, '保存设置').click()
  await bridge(page)
  const dialog = page.getByRole('dialog', { name: '切换模型' })
  const picker = page.getByRole('combobox', { name: '切换模型' })
  await send(page, '切换到另一个模型')
  await expect(dialog).toContainText('Vell 助手')
  await expect(picker.locator('option:checked')).toHaveText('other')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('已取消切换')
  await expect(picker.locator('option:checked')).toHaveText('other')
  await send(page, '切换到另一个模型')
  await dialog.getByLabel('目标模型').selectOption({ label: 'local-test' })
  await dialog.getByRole('button', { name: '确认切换' }).click()
  await expect(picker.locator('option:checked')).toHaveText('local-test')
  const { results } = await trace(page)
  expect(results.at(-1)?.result).toMatchObject({ status: 'scheduled' })
  expect(JSON.stringify(results.at(-1)?.result)).not.toMatch(/local-test|mock.invalid/)
  expect((await project(page)).messages.some((m) => m.answer === '已安排切换')).toBe(true)
  await expect(page.locator('.exchange')).toHaveCount(2)
  await send(page, '继续')
  await expect(page.locator('.exchange').last()).toContainText('普通回复')
  const { calls } = await trace(page)
  expect(calls[2]).toMatchObject({ model: 'local-test', sessionId: calls[0].sessionId })
  expect(calls[2].history.at(-1)?.content).toBe('已安排切换')
})

test('内置助手发现应用更新，拒绝越权、支持取消，确认后返回版本并等待本机安装', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  const review = page.getByRole('dialog', { name: '检查 Vell 更新' })
  await send(page, '检查软件更新')
  await expect(review).toContainText('Vell 助手')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('已取消检查')
  expect(await page.evaluate(() => sessionStorage.getItem('checked-update'))).toBeNull()
  await send(page, '检查软件更新')
  await review.getByRole('button', { name: '检查更新' }).click()
  await expect(button(page, '下载更新')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('可更新至 1.1.0')
  const { results } = await trace(page)
  expect(results.at(-1)?.result).toMatchObject({
    status: 'interactive', latestVersion: '1.1.0', incremental: true, downloadBytes: 1048576, fullBytes: 8388608,
  })
  expect(results.at(-1)?.result).not.toHaveProperty('notes')
})

test('内置助手只能在用户确认后打开 Vell 项目目录，不接触本机路径', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  const dialog = page.getByRole('dialog', { name: '打开项目目录' })
  const exchange = page.locator('.exchange').last()
  await send(page, '打开我的项目目录')
  await expect(dialog).toContainText('项目文件是原始数据')
  await page.keyboard.press('Escape')
  await expect(exchange).toContainText('已取消打开')
  expect(await page.evaluate(() => sessionStorage.getItem('folder'))).toBeNull()
  await send(page, '打开我的项目目录')
  await dialog.getByRole('button', { name: '打开目录' }).click()
  await expect(exchange).toContainText('项目目录已打开')
  const saved = await project(page)
  expect(await page.evaluate(() => sessionStorage.getItem('folder'))).toBe(saved.id)
  const { results } = await trace(page)
  expect(results.at(-1)?.result).toMatchObject({ directories: ['Papers', 'Notes'], status: 'opened' })
  expect(results.at(-1)?.result).not.toHaveProperty('path')
})

test('目录查询不依赖项目授权，中断后键盘恢复且不会重复保存', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await send(page, '查一下有哪些导图操作')
  const exchange = page.locator('.exchange').last()
  await expect(exchange).toContainText('可以生成导图')
  expect((await project(page)).messages[0].excludeFromHistory).toBeFalsy()
  await send(page, '任务恢复测试')
  await page.getByRole('dialog', { name: '保存笔记' }).getByRole('button', { name: '确认执行' }).click()
  await expect(exchange).toContainText('模拟模型中断')
  await expect(exchange).toContainText('保存笔记 · 已保存')
  await expect(exchange).not.toContainText('上下文约')
  const meter = page.locator('.composer-tools').getByRole('button', { name: '上下文用量' })
  await meter.press('Enter')
  const hint = page.getByRole('tooltip')
  await expect(hint).toContainText('15%')
  await expect(hint).toContainText('4,800 / 32,768 Token')
  await expect(hint).toContainText('另精简 2 项')
  await meter.press('Escape')
  await expect(hint).toHaveCount(0)
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 900, height: 630 })
  await exchange.getByRole('button', { name: '继续未完成的任务' }).press('Enter')
  await expect(question(page)).toHaveValue('')
  await expect(exchange).toContainText('已跳过重复保存')
  await expect(page.getByRole('dialog', { name: '保存笔记' })).toHaveCount(0)
  await page.setViewportSize({ width: 1360, height: 820 })
  expect((await project(page)).notes).toHaveLength(1)
  expect((await trace(page)).calls.at(-1)?.prompt).not.toContain('只记录一次')
})

test('参考图只生成可编辑的预览，取消不写入，确认后可双击改字', async ({ page }) => {
  await setup(page)
  await bridge(page)
  const input = process.env.VELL_TEST_SCENE
    ? readFileSync(process.env.VELL_TEST_SCENE + '.json', 'utf8')
    : JSON.stringify({
        title: '多层融合',
        width: 1000,
        height: 600,
        drawing:
          'B 40 30 920 540 20 325599 ffffff\nT 500 100 24 000000 b Stage I\nI vector 90 140 60 280 224466\nA 223355 2 170 270 650 270 650 340\nO 620 340 60 60 223355 ffffff',
      })
  await page.evaluate((input) => sessionStorage.setItem('test-drawing', input), input)
  await pastePictures(question(page))
  await expect(page.locator('.chat-images img').first()).toBeVisible()
  await send(page, '按参考图重绘')
  await expect(page.getByRole('dialog', { name: '发送预览' })).toHaveCount(0)
  await button(page, '关闭绘图预览').click()
  await expect(page.locator('.drawing-live')).toHaveCount(0)
  const preview = page.getByRole('button', { name: /预览示意图/ })
  await expect(preview).toBeVisible()
  await preview.click()
  await expect(page.getByRole('dialog').getByRole('img', { name: JSON.parse(input).title })).toContainText(
    'Stage I',
  )
  await page.keyboard.press('Escape')
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await preview.click()
  await button(page, '新建画布并打开').click()
  await button(page, '暂停绘制').click()
  await button(page, '绘制下一步').click()
  await button(page, '接管画布').click()
  await button(page, '让 AI 继续').click()
  await button(page, '立即完成').click()
  const heading = page.getByRole('button', { name: /文字 · Stage I/ }).first()
  await heading.dblclick()
  await page.getByLabel('元素文字').fill('新阶段')
  await page.getByLabel('元素文字').press('Enter')
  await expect(button(page, '文字 · 新阶段')).toBeVisible()
  expect((await project(page)).plots).toHaveLength(1)
})

test('附图绘制在主画布逐批更新，停止忽略迟到批次，确认直接编辑且不重复回放', async ({ page }) => {
  await setup(page)
  await bridge(page)
  await page.locator('#left').getByRole('button', { name: '绘图', exact: true }).click()
  const board = page.getByLabel('绘图画布', { exact: true })
  await expect(board).toBeVisible()
  const live = page.locator('#middle').getByRole('region', { name: '实时绘图预览' })
  const begin = async () => {
    await pastePictures(question(page))
    await expect(page.locator('.chat-images img').first()).toBeVisible()
    await send(page, '原样复刻所附图片')
    await expect(live).toContainText('第 1 批')
    await expect(live).toContainText('1 个元素')
    await expect(board).toBeHidden()
  }
  await begin()
  await live.getByRole('button', { name: '取消绘制' }).click()
  await expect(live).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-finish-drawing')))
  await expect(page.locator('.exchange').last()).toContainText('任务已停止')
  await expect(board).toBeVisible()
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1060, height: 720 })
  await begin()
  await live.getByRole('button', { name: '后台绘制' }).click()
  await expect(board).toBeVisible()
  await expect(button(page, '返回绘图预览')).toBeVisible()
  await page.getByLabel('画布名称').fill('后台绘制期间的编辑')
  await button(page, '查看绘制').press('Enter')
  await expect(live).toContainText('1 个元素')
  await live.getByRole('button', { name: '后台绘制' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-next-drawing')))
  await expect(page.locator('.drawing-progress-preview')).toContainText('2 条连线')
  await expect(board).toBeVisible()
  await expect(live).toHaveCount(0)
  await button(page, '返回绘图预览').click()
  await expect(live.getByRole('img', { name: '按图复刻' })).toContainText('Input')
  await expect(live).toContainText('2 条连线')
  await live.getByRole('button', { name: '后台绘制' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-finish-drawing')))
  await expect(button(page, '查看草图')).toBeVisible()
  await expect(live).toHaveCount(0)
  await expect(page.getByLabel('画布名称')).toHaveValue('后台绘制期间的编辑')
  expect((await project(page)).plots).toHaveLength(1)
  await button(page, '查看草图').click()
  await expect(live).toContainText('草图已完成')
  await live.getByRole('button', { name: '新建画布并打开' }).press('Enter')
  await expect(page.locator('.drawing-live')).toHaveCount(0)
  await expect(button(page, '模块 · Input')).toBeVisible()
  expect((await project(page)).plots).toHaveLength(2)
})

test('原图重绘保留组件、文字与嵌套分区，双击改字、拖动标题带走子组和连线，取消不写入', async ({ page }) => {
  await setup(page)
  await bridge(page)
  const bytes = process.env.VELL_TEST_REFERENCE
    ? readFileSync(process.env.VELL_TEST_REFERENCE)
    : (await diagramReference(page)).buffer
  await page
    .getByLabel('选择对话图片')
    .setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: bytes })
  await expect(page.locator('.chat-images img').first()).toBeVisible()
  await send(page, '原样复刻所附图片，逐步绘制')
  await expect(page.getByRole('dialog', { name: '发送预览' })).toHaveCount(0)
  await expect(page.locator('.drawing-progress-preview')).toContainText('已收到第 1 批')
  const live = page.locator('#middle').getByRole('region', { name: '实时绘图预览' })
  await expect(live.getByRole('img', { name: '按图复刻' })).toBeVisible()
  await expect(live).toContainText('等待下一批图元')
  await expect(live).toContainText('第 1 批')
  await expect(live).toContainText('1 个元素')
  await expect(live.getByRole('button', { name: '新建画布并打开' })).toHaveCount(0)
  await expect(page.getByRole('timer')).toContainText('本轮用时')
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await live.getByRole('button', { name: '暂停绘制' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-next-drawing')))
  const progress = page.locator('.drawing-progress-preview')
  await expect(progress).toContainText('已收到第 2 批')
  await expect(live).toContainText('第 2 批')
  const scene = live.getByRole('img', { name: '按图复刻' })
  await expect(scene).not.toContainText('Encoder')
  await live.getByRole('button', { name: '绘制下一步' }).click()
  await expect(scene).toContainText('Encoder')
  await live.getByRole('button', { name: '继续绘制' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-next-drawing')))
  await expect(progress).toContainText('已收到完整草图')
  await expect(progress).toContainText('2 条连线')
  await expect(scene).toContainText('Output')
  await expect(scene).toContainText('Encoder')
  await expect(live).toContainText('2 条连线')
  await expect(live.getByRole('button', { name: '新建画布并打开' })).toHaveCount(0)
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await expect(page.getByRole('button', { name: /预览示意图/ })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-finish-drawing')))
  await expect(progress).toHaveCount(0)
  await expect(page.getByRole('timer')).toHaveCount(0)
  await expect(live).toContainText('草图已完成')
  await live.getByRole('button', { name: '关闭绘图预览' }).click()
  await expect(live).toHaveCount(0)
  const preview = page.getByRole('button', { name: /预览示意图/ })
  await preview.click()
  const sheet = page.getByRole('dialog').getByRole('img', { name: '按图复刻' })
  await expect(sheet.locator('path')).not.toHaveCount(0)
  await expect(sheet.locator('image')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await preview.click()
  await button(page, '新建画布并打开').click()
  await button(page, '暂停绘制').click()
  await button(page, '绘制下一步').click()
  await button(page, '立即完成').click()
  const module = button(page, '模块 · Input')
  await expect(module).toBeVisible()
  await module.dblclick()
  await page.getByLabel('元素文字').fill('Embedding')
  await page.getByLabel('元素文字').press('Enter')
  const renamed = button(page, '模块 · Embedding')
  await expect(renamed).toBeVisible()
  await renamed.click()
  await button(page, '选中上级分组').click()
  await expect(button(page, '分组框 · block')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '选中上级分组').click()
  await expect(button(page, '分组框 · encoder')).toHaveAttribute('aria-pressed', 'true')
  const before = await renamed.boundingBox()
  const header = button(page, '模块 · Encoder')
  const start = await header.boundingBox()
  const result = button(page, '模块 · Output')
  const end = await result.boundingBox()
  const edge = page.locator('.diagram-overlay [data-edge]').last()
  const oldPath = await edge.getAttribute('d')
  const x = start!.x + start!.width / 2,
    y = start!.y + start!.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 20, y + 24, { steps: 4 })
  await page.mouse.up()
  expect((await renamed.boundingBox())!.x).toBeGreaterThan(before!.x + 10)
  expect((await result.boundingBox())!.x).toBeCloseTo(end!.x, 1)
  expect(await edge.getAttribute('d')).not.toEqual(oldPath)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  const stored = await project(page)
  expect(stored.plots).toHaveLength(1)
  expect(JSON.stringify(stored)).not.toContain('data:image/png')
  await page.reload()
  await expect(renamed).toBeVisible()
  await expect(button(page, '文字 · Scores')).toBeVisible()
  await expect(page.getByRole('button', { name: '矢量轮廓' })).toHaveCount(0)
})

test('助手发现原图重绘的独立轮廓选项，拒绝越权参数，取消不落盘，保存后能继续查看画布', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await send(page, '请仅描摹轮廓')
  const dialog = page.getByRole('dialog', { name: '描摹轮廓' })
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.locator('.exchange').last()).toContainText('已取消重绘')
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await send(page, '请仅描摹轮廓')
  await dialog.getByLabel('选择本机文件').setInputFiles(await diagramReference(page))
  await button(page, '开始重绘').click()
  await button(page, '立即完成').click()
  await expect(page.locator('.exchange').last()).toContainText('已核对矢量图')
  expect((await project(page)).plots).toHaveLength(1)
})

test('助手发现单光标导图，按批绘制、取消、续画及保存后读取', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await button(page, '暗色').click()
  const next = () => page.evaluate(() => window.dispatchEvent(new Event('fixture-next-mind')))
  const live = page.getByRole('region', { name: '实时绘制思维导图' })
  await send(page, '单光标导图')
  await button(page, '开始绘制').click()
  await expect(live.locator('[data-cursor]')).toHaveCount(1)
  await button(page, '取消绘制').click()
  await next()
  await expect(page.locator('.exchange').last()).toContainText('已取消绘制导图')
  expect((await project(page)).mindMaps ?? []).toHaveLength(0)

  await send(page, '单光标导图')
  await button(page, '开始绘制').click()
  await button(page, '暂停绘制').click()
  await page.setViewportSize({ width: 920, height: 670 })
  await expect(live.locator('[data-cursor]')).toHaveCount(1)
  await expect(live.getByLabel('绘图光标')).toHaveCount(0)
  await expect(live.getByRole('button', { name: /回放/ })).toHaveCount(0)
  await button(page, '绘制下一步').click()
  await expect(live.locator('.me-tpc:visible')).toHaveCount(1)
  await expect(live.locator('g[data-topic]:visible')).toHaveCount(0)
  await button(page, '绘制下一步').click()
  await expect(live.locator('.me-tpc:visible')).toHaveCount(2)
  await expect(live.locator('g[data-topic]:visible')).toHaveCount(1)
  await expect(live.getByLabel('绘制速度')).toBeVisible()
  expect(await live.locator('.mm-bar').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
    1,
  )
  await live.screenshot({ path: test.info().outputPath('mindmap.png') })
  await button(page, '显示整批').click()
  await button(page, '继续绘制').click()
  await expect(live).toContainText('等待下一批节点')
  await expect(live.locator('.me-tpc:visible')).toHaveCount(3)
  await page.setViewportSize({ width: 1440, height: 900 })
  expect((await project(page)).mindMaps ?? []).toHaveLength(0)
  await next()
  await expect(live.locator('[data-cursor]')).toHaveCount(1)
  await expect(live.locator('.me-tpc:visible')).toHaveCount(3)
  await live.getByLabel('绘制速度').selectOption('4')
  await expect(page.locator('.exchange').last()).toContainText('导图已核对')
  await expect(page.locator('[data-cursor]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /回放/ })).toHaveCount(0)
  await expect(page.locator('.me-tpc:visible')).toHaveCount(5)
  const { mindMaps } = await project(page)
  expect(mindMaps).toHaveLength(1)
  expect(mindMaps![0].nodes[3].parentId).toBe(mindMaps![0].nodes[1].id)
  expect((await trace(page)).results.map((r) => r.result)).toContainEqual(
    expect.objectContaining({
      status: 'saved',
      cursors: 1,
      nodes: 5,
      mindMapId: expect.stringMatching(/^mindmap:/),
    }),
  )
  await send(page, '修订单光标导图')
  const dialog = page.getByRole('dialog', { name: '修改思维导图' })
  await expect(dialog).toContainText('研究方法 → 模型结构')
  await expect(dialog).toContainText('模型结构 → 位置编码')
  await button(page, '开始绘制').click()
  await expect(live).toContainText('0 / 2')
  await button(page, '立即完成').click()
  await expect(page.locator('.exchange').last()).toContainText('已修改原图')
  await expect(page.locator('.me-tpc:visible')).toHaveCount(6)
  await button(page, '撤销').click()
  expect((await project(page)).mindMaps![0].nodes).toEqual(mindMaps![0].nodes)
  await button(page, '重做').click()
  await expect(page.locator('.me-tpc').filter({ hasText: '位置编码' })).toBeVisible()
})

test('助手发现实时绘图，拒绝越权，取消不入库，末批保存后可继续查阅', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await send(page, '分批绘制')
  await button(page, '取消绘制').click()
  await expect(page.locator('.exchange').last()).toContainText('取消实时绘图')
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await send(page, '分批绘制')
  await expect(page.locator('.drawing-live')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.exchange').last()).toContainText('实时绘图已核对')
  await expect(button(page, '文字 · 输入')).toBeVisible()
  await expect(button(page, '文字 · 输出')).toBeVisible()
})

test('助手多光标绘制和修订可取消，完成后同轮读取并可整轮撤销', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await send(page, '多光标绘制和修订')
  await expect(page.locator('[data-cursor]')).toHaveCount(3)
  await button(page, '取消绘制').click()
  await expect(page.locator('.exchange').last()).toContainText('已取消绘制')
  expect((await project(page)).plots ?? []).toHaveLength(0)
  await send(page, '多光标绘制和修订')
  await button(page, '暂停绘制').click()
  await button(page, '立即完成').click()
  await expect(page.locator('[data-cursor]')).toHaveCount(2)
  await expect(page.locator('.exchange').last()).toContainText('已核对新标签')
  await expect(button(page, '模块 · 视觉')).toBeVisible()
  const { results } = await trace(page)
  expect(results.map((r) => r.result)).toContainEqual(
    expect.objectContaining({
      status: 'saved',
      drawing: { outcome: 'completed', completed: 2, total: 2, cursors: 2 },
    }),
  )
  await button(page, '撤销绘图更改').click()
  await expect(button(page, '模块 · 图像')).toBeVisible()
  await expect(button(page, '模块 · 文本')).toBeVisible()
  await button(page, '重做绘图更改').click()
  await expect(button(page, '模块 · 语言')).toBeVisible()
  const saved = (await project(page)).plots
  await send(page, '多光标回放')
  await expect(page.getByRole('region', { name: '绘图回放' })).toBeVisible()
  await button(page, '立即完成').click()
  await expect(page.locator('.exchange').last()).toContainText('已完成回放')
  expect((await project(page)).plots).toEqual(saved)
})

test('暗色窄窗口中手改再交还，助手完成剩余步骤并接着修订', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await button(page, '暗色').click()
  await send(page, '多光标绘制和修订')
  await button(page, '暂停绘制').click()
  await button(page, '绘制下一步').click()
  await button(page, '接管画布').click()
  await page.setViewportSize({ width: 920, height: 670 })
  const bar = page.getByRole('group', { name: '已接管画布' })
  await expect(bar).toBeVisible()
  expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await button(page, '模块 · 融合').dblclick()
  await page.getByLabel('元素文字').fill('手动融合')
  await page.getByLabel('元素文字').press('Enter')
  await button(page, '让 AI 继续').press('Enter')
  await button(page, '立即完成').click()
  await expect(page.locator('.exchange').last()).toContainText('已核对新标签')
  await expect(button(page, '模块 · 手动融合')).toBeVisible()
  await expect(button(page, '模块 · 检索')).toBeVisible()
  await expect(page.locator('[data-edge]')).toHaveCount(3)
  await page.setViewportSize({ width: 1440, height: 900 })
  expect((await project(page)).plots).toHaveLength(1)
})

test('助手接管后选择结束绘制，余下步骤及本轮后续自动修改都停止', async ({ page }) => {
  await setup(page, true)
  await bridge(page)
  await send(page, '多光标绘制和修订')
  await button(page, '暂停绘制').click()
  await page.locator('.drawing-live').getByLabel('绘图光标').selectOption('2')
  await button(page, '绘制下一步').click()
  await button(page, '接管画布').click()
  await expect(button(page, '让 AI 继续')).toBeVisible()
  await expect(page.locator('[data-node]')).toHaveCount(2)
  await expect(page.locator('[data-edge]')).toHaveCount(0)
  await page.locator('[data-node]').first().dblclick()
  await page.getByLabel('元素文字').fill('手工接管')
  await page.getByLabel('元素文字').press('Enter')
  await button(page, '结束绘制').click()
  await expect(page.locator('.exchange').last()).toContainText('画布已交还')
  await expect(button(page, '模块 · 手工接管')).toBeVisible()
})
