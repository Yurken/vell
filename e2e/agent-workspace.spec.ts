import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { button, pastePictures, project, question, send, setup } from './assistantFixture'
import { localSearchModel, localSearchRequests } from './localSearchModel'
import { fillNote } from './noteEditor'
import { openModelSettings } from './openModelSettings'
import { metadataPaper } from './metadataPaper'
import { textPaper } from './textPaper'
import { linkManuscript, selectedCitation } from './texPaperLinks'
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
    entries?: { title: string; key?: string; paperId?: string }[]
    uses?: { draftId: string; fileName: string; citationKey: string; occurrence: number }[]
    paperId?: string
    citationKey?: string
    bibFile?: string
    added?: boolean
    occurrence?: number
    drawing?: { outcome: string }
    status?: string
    latestVersion?: string
    noteId?: string
    memoryId?: string
    sources?: { noteId?: string; runId?: string; sourceStatus: string }[]
    sourceStatus?: string
    paused?: boolean
    fileName?: string
    translationId?: string
    actions?: string[][]
    mode?: string
    candidateOnly?: boolean
    unmatchedIdentifiers?: string[]
    items?: {
      id: string
      kind?: string
      status?: string
      memoryId?: string
      page?: number
      noteId?: string
      sourceStatus?: string
      plotId?: string
      paused?: boolean
      updated?: number
      offset?: number
      snippet?: string
      text?: string
      match?: string
    }[]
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
            if (request.actionTools && request.prompt === '仅检索原始实验候选') {
              const reply = await tool('search_project', { kind: 'note', query: '原始实验' })
              text = reply.result.items?.[0]?.snippet ?? '无候选'
            }
            if (request.actionTools && request.prompt === '读取原始实验笔记') {
              const reply = await tool('read_project', { id: 'note:1' })
              text = reply.result.text ?? '无笔记'
            }
            if (request.actionTools && request.prompt === '从证据关系列表查笔记') {
              const reply = await tool('run_action', { name: 'vell_list_evidence', args: { limit: 1 } })
              text = reply.result.items?.[0]?.text ?? '无证据'
            }
            if (request.actionTools && request.prompt === '按序号查单条证据') {
              const reply = await tool('run_action', {
                name: 'vell_get_record',
                args: { collection: 'evidence', index: 0 },
              })
              text = reply.result.text ?? '无证据'
            }
            if (request.actionTools && request.prompt === '读取 LaTeX 结果章节') {
              const reply = await tool('run_action', {
                name: 'vell_export_draft',
                args: { format: 'tex', fileName: 'results.tex' },
              })
              text = reply.result.text ?? '无章节'
            }
            if (request.prompt === '复述刚才的旧数值' && request.history.at(-1)?.content.includes('0.347'))
              text = '此前的数值是零点三四七。'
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
            if (request.actionTools && request.prompt.startsWith('请记下未核实的 MRR=0.347，再查笔记数量')) {
              if (!request.prompt.includes('上次中断')) {
                const reply = await tool('run_action', {
                  name: 'vell_save_memory',
                  args: { text: '未核实的 MRR=0.347', recall: 'manual', scope: 'project' },
                })
                if (reply.result.status !== 'cancelled') throw Error('未收到记忆取消结果')
                emit({ type: 'error', message: '取消记忆后中断' })
                cb({ index: seq, end: true })
                return
              }
              const notes = await tool('list_project', { kind: 'note' })
              if (notes.ok && !notes.result.items?.length) text = '已继续查阅，暂无笔记'
            }
            if (request.actionTools && request.prompt === '合并两份出处为一条记忆') {
              const list = await tool('list_actions', { query: '多份出处' })
              const name = list.result.actions?.find(([id]) => id === 'vell_save_memory')?.[0]
              const sources = [
                { noteId: 'note:1', sourceQuote: '改为 24' },
                { runId: 'run:1', sourceQuote: '0.347' },
              ]
              const args = { text: 'R28 使用 24，MRR 达 0.347', recall: 'relevant', sources }
              await tool('read_project', { id: 'note:1' })
              const skipped = await tool('run_action', { name, args })
              if (skipped.ok) throw Error('未读实测结果时不得保存')
              await tool('read_project', { id: 'run:1' })
              const saved = await tool('run_action', { name, args })
              if (saved.result.status === 'cancelled') text = '已取消合并'
              else if (saved.result.sources?.length === 2) {
                const [decision, result] = saved.result.sources
                const a = await tool('read_project', { id: decision.noteId })
                const b = await tool('read_project', { id: result.runId })
                if (a.result.text?.includes('改为 24') && b.result.text?.includes('0.347'))
                  text = '已回查两处原文'
              }
            }
            if (request.actionTools && request.prompt === '记下实验决策并关联出处') {
              const list = await tool('list_actions', { query: '记忆出处' })
              const name = list.result.actions?.find(([id]) => id === 'vell_save_memory')?.[0]
              const found = await tool('search_project', { kind: 'note', query: '训练样本' })
              const noteId = found.result.items?.[0]?.id
              if (!name || !noteId) throw Error('未发现记忆工具或出处')
              const original = await tool('read_project', { id: noteId })
              if (!original.result.text?.includes('16 个')) throw Error('未读回出处')
              const args = { text: '训练批次设为 16', recall: 'always', noteId, sourceQuote: '每批用 16 个训练样本。' }
              const fake = await tool('run_action', { name, args: { ...args, sourceQuote: '每批用 64 个训练样本。' } })
              if (fake.ok) throw Error('不应接受未读到的选段')
              const outside = await tool('run_action', { name, args: { ...args, noteId: 'note:999' } })
              if (outside.ok) throw Error('未拒绝错误编号')
              const saved = await tool('run_action', { name, args })
              if (saved.result.status === 'cancelled') text = '取消保存实验决策'
              else if (saved.result.sourceStatus === 'current') {
                const lookup = await tool('run_action', { name: 'vell_list_memories', args: {} })
                const item = lookup.result.items?.[0]
                if (item?.id !== saved.result.memoryId || item?.noteId !== noteId) throw Error('未关联原笔记')
                const proof = await tool('read_project', { id: item.noteId })
                if (proof.result.text === original.result.text) text = '已关联并回查出处'
              }
            }
            if (request.actionTools && request.prompt.startsWith('查询待核对的记忆')) {
              const list = await tool('list_actions', { query: '待核对' })
              const name = list.result.actions?.find(([id]) => id === 'vell_list_memories')?.[0]
              if (!name) throw Error('未发现记忆查阅操作')
              const lookup = await tool('run_action', { name, args: { reviewOnly: true } })
              if (lookup.result.status === 'cancelled') text = '取消核对'
              else {
                const [item] = lookup.result.items ?? []
                if (item?.sourceStatus !== 'changed' || !item.noteId) throw Error('未读到变化的记忆')
                const latest = await tool('read_project', { id: item.noteId })
                text = '已找到待核对的出处 ' + latest.result.text
              }
            }
            if (request.actionTools && request.prompt === '请记住文献排版偏好') {
              const list = await tool('list_actions', { query: '长期记忆' })
              const name = list.result.actions?.find(([id]) => id === 'vell_save_memory')?.[0]
              if (!name) throw Error('未发现记忆工具')
              const args = { text: '文献按年份排序', recall: 'relevant', scope: 'papers' }
              const denied = await tool('run_action', { name, args: { ...args, projectId: 'other' } })
              if (denied.ok) throw Error('未拒绝跨项目申请')
              const saved = await tool('run_action', { name, args })
              const memoryId = saved.result.memoryId
              if (memoryId && saved.result.status === 'saved') {
                const lookup = await tool('run_action', { name: 'vell_list_memories', args: {} })
                if (lookup.result.items?.[0]?.id !== memoryId) throw Error('无法继续查阅新记忆')
                const deleted = await tool('run_action', { name: 'vell_delete_memory', args: { memoryId } })
                if (deleted.result.status === 'cancelled') text = '偏好已记录，删除已取消'
              }
            }
            if (request.actionTools && request.prompt === '核对第一轮读完的记忆') {
              const list = await tool('list_actions', { query: '已读记忆' })
              const name = list.result.actions?.find(([id]) => id === 'vell_turn_memories')?.[0]
              if (!name) throw Error('未发现按轮查阅操作')
              const denied = await tool('run_action', { name, args: { projectId: 'outside', turn: 1 } })
              if (denied.ok) throw Error('不应允许指定其他项目')
              const lookup = await tool('run_action', { name, args: { turn: 1 } })
              const ref = lookup.result.items?.[0]
              if (lookup.result.status === 'cancelled') text = '已取消核对'
              else if (ref?.kind === 'manual' && ref.status === 'current' && ref.memoryId === 'memory:2') {
                const item = await tool('run_action', {
                  name: 'vell_get_record', args: { collection: 'memories', id: ref.memoryId },
                })
                text = item.result.text ?? '未读到记忆'
              }
            }
            if (request.actionTools && request.prompt.startsWith('请匹配我的偏好')) {
              const list = await tool('list_actions', { query: '匹配记忆' })
              const name = list.result.actions?.find(([id]) => id === 'vell_list_memories')?.[0]
              if (!name) throw Error('未找到匹配记忆操作')
              const args = { forQuestion: '如何解释缩写' }
              const denied = await tool('run_action', { name, args: { ...args, projectId: 'other' } })
              if (denied.ok) throw Error('未拒绝跨项目申请')
              const lookup = await tool('run_action', { name, args })
              if (lookup.result.status === 'cancelled') text = '查阅已取消'
              else if (lookup.result.items?.length === 1 && lookup.result.items[0].id === 'memory:2')
                text = '按本轮匹配的偏好继续'
            }
            if (request.actionTools && /^本会话(暂停|恢复)记忆/.test(request.prompt)) {
              const paused = request.prompt.startsWith('本会话暂停')
              const list = await tool('list_actions', { query: '本会话 暂停记忆' })
              const name = list.result.actions?.find(([id]) => id === 'vell_set_memory_pause')?.[0]
              if (!name) throw Error('未找到会话记忆操作')
              const read = () => tool('run_action', { name: 'vell_list_memories', args: {} })
              const memory = (await read()).result.items?.[0]
              if (!memory?.id || !memory.updated) throw Error('未找到记忆和版本')
              const memoryId = memory.id
              const args = { memoryId, paused, expectedUpdated: memory.updated }
              const stale = await tool('run_action', {
                name,
                args: { ...args, expectedUpdated: memory.updated - 1 },
              })
              if (stale.ok) throw Error('未拒绝过期版本')
              const denied = await tool('run_action', { name, args: { ...args, projectId: 'other' } })
              if (denied.ok) throw Error('未拒绝跨项目申请')
              const result = await tool('run_action', { name, args })
              if (result.result.status === 'cancelled') text = '本次调整已取消'
              else if (result.result.status === 'saved' && result.result.paused === paused) {
                const entry = (await read()).result.items?.[0]
                if (entry?.id !== memoryId || entry.paused !== paused) throw Error('调整后状态不一致')
                text = paused ? '已暂停这条偏好' : '已恢复这条偏好'
              }
            }
            if (request.actionTools && request.prompt === '查一下有哪些导图操作') {
              const list = await tool('list_actions', { module: '导图' })
              text = list.result.actions?.some((row) => row[0] === 'vell_create_mindmap')
                ? '可以生成导图'
                : '未找到导图'
            }
            const focus = request.workspace?.focus
            if (request.actionTools && focus && request.prompt === '核对定理前提') {
              const list = await tool('list_actions', { query: '定理前提' })
              const name = list.result.actions?.find(([id]) => id === 'vell_set_note_premise')?.[0]
              if (!name) throw Error('未找到前提操作')
              const paperId = 'paper:' + focus.paper
              const original = await tool('read_paper', { id: paperId, page: 1 })
              const notes = await tool('run_action', { name: 'vell_list_notes', args: {} })
              const noteId = notes.result.items?.[0]?.id
              const args = { noteId, action: 'add', source: { paperId, page: 1, quote: original.result.text?.trim() } }
              if ((await tool('run_action', { name, args: { ...args, projectId: 'other' } })).ok)
                throw Error('未拒绝跨项目写入')
              const saved = await tool('run_action', { name, args })
              if (saved.result.status === 'cancelled') text = '取消关联'
              else if (saved.result.status === 'saved' && saved.result.noteId === noteId) {
                const md = await tool('run_action', { name: 'vell_export_note', args: { noteId } })
                if (md.result.text?.match(/第 2 页[^]*All norms[^]*第 1 页[^]*finite dimensional/))
                  text = '已核对定理与前提的页码'
              }
            }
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
            if (request.actionTools && request.prompt === '查找并打开论文的第二处引用') {
              const catalog = await tool('list_actions', { module: '阅读', query: '引用位置' })
              const read = catalog.result.actions?.find(([name]) => name === 'vell_export_draft')?.[0]
              const open = catalog.result.actions?.find(([name]) => name === 'vell_open')?.[0]
              if (!read || !open) throw Error('无法发现引用操作')
              const bib = await tool('run_action', { name: read, args: { format: 'bibliography' } })
              const paperId = bib.result.entries?.find((e) => e.key === 'trial')?.paperId
              if (paperId !== 'paper:1') throw Error('原文编号错误')
              const args = { paperId, format: 'citation_uses' }
              if ((await tool('run_action', { name: read, args: { ...args, projectId: 'outside' } })).ok)
                throw Error('越权查阅了其他项目')
              const uses = await tool('run_action', { name: read, args })
              const found = uses.result.uses?.find((u) => u.occurrence === 2)
              if (!found) throw Error('没有找到第 2 处')
              const { draftId, fileName, citationKey, occurrence } = found
              const where = { view: 'write', id: draftId, fileName, citationKey, occurrence, paperId }
              if ((await tool('run_action', { name: open, args: { ...where, paperId: 'paper:9' } })).ok)
                throw Error('接受了无权访问的文献')
              const result = await tool('run_action', { name: open, args: where })
              if (result.result.status === 'cancelled') text = '已取消定位'
              if (result.result.status === 'opened' && result.result.occurrence === 2) {
                const chapter = await tool('run_action', {
                  name: read,
                  args: { draftId, fileName: result.result.fileName },
                })
                if (chapter.result.text?.includes('重复实验\\citep[附录]{trial}'))
                  text = '已打开并核对附录引用'
              }
            }
            if (request.actionTools && request.prompt === '打开匹配书目的原文') {
              const bib = await tool('run_action', {
                name: 'vell_export_draft',
                args: { format: 'bibliography' },
              })
              const paperId = bib.result.entries?.find((e) => e.key === 'trial')?.paperId
              const result = await tool('run_action', { name: 'vell_open', args: { view: 'pdf', paperId } })
              if (result.result.status === 'opened' && result.result.paperId === paperId) text = '已返回原文'
            }
            if (request.actionTools && request.prompt.split('\n')[0] === '打开这篇文稿的书目') {
              const catalog = await tool('list_actions', { module: '写作', query: '打开文件' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_open')?.[0]
              if (!name) throw Error('未找到打开文件操作')
              const args = { view: 'write', id: 'draft:1', fileName: 'refs.bib' }
              if ((await tool('run_action', { name, args: { ...args, fileName: '../refs.bib' } })).ok)
                throw Error('接受了文稿外文件')
              const opened = await tool('run_action', { name, args })
              if (opened.result.status === 'cancelled') text = '取消打开文件'
              if (opened.result.status === 'opened' && opened.result.fileName === args.fileName) {
                const read = await tool('run_action', {
                  name: 'vell_export_draft',
                  args: { draftId: args.id, fileName: opened.result.fileName },
                })
                if (read.result.text?.includes('title={Alpha}')) text = '已打开并查阅书目'
              }
            }
            if (request.actionTools && request.prompt.split('\n')[0] === '从文献库引用到章节') {
              const catalog = await tool('list_actions', { module: '文献库', query: '追加书目' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_insert_tex_citation')?.[0]
              if (!name) throw Error('找不到引用操作')
              const args = {
                draftId: 'draft:2',
                fileName: 'eval.tex',
                paperId: 'paper:1',
                bibFile: 'refs.bib',
                afterText: '重复实验',
              }
              const read = (fileName: string) =>
                tool('run_action', { name: 'vell_export_draft', args: { fileName } })
              const chapter = await read(args.fileName)
              const before = await read(args.bibFile)
              for (const invalid of [
                { paperId: 'paper:99' },
                { bibFile: '../refs.bib' },
                { projectId: 'outside' },
              ])
                if ((await tool('run_action', { name, args: { ...args, ...invalid } })).ok)
                  throw Error('错误接受了未授权的目标')
              const write = await tool('run_action', { name, args })
              const after = await read(args.bibFile)
              const updated = await read(args.fileName)
              const { status, citationKey, bibFile, added, paperId } = write.result
              if (
                status === 'cancelled' &&
                before.result.text === after.result.text &&
                chapter.result.text === updated.result.text
              )
                text = '取消后书目和章节均未更改'
              if (
                status === 'saved' &&
                added &&
                bibFile === args.bibFile &&
                paperId === args.paperId &&
                after.result.text?.includes('{' + citationKey + ',') &&
                updated.result.text?.includes('\\citep[附录]{trial,' + citationKey + '}')
              ) {
                const check = await tool('run_action', {
                  name: 'vell_export_draft',
                  args: { format: 'citation_uses', paperId },
                })
                if (
                  check.result.uses?.some(
                    (u) => u.fileName === args.fileName && u.citationKey === citationKey,
                  )
                )
                  text = '已核对新增书目、章节和原文引用位置'
              }
            }
            if (request.actionTools && request.prompt.split('\n')[0] === '给实验结果插入引用') {
              const catalog = await tool('list_actions', { module: '写作', query: '插入引用' })
              const name = catalog.result.actions?.find(([id]) => id === 'vell_insert_tex_citation')?.[0]
              if (!name) throw Error('找不到插入引用操作')
              const file = { draftId: 'draft:1', fileName: 'main.tex' }
              const bib = await tool('run_action', {
                name: 'vell_export_draft',
                args: { format: 'bibliography' },
              })
              const read = () => tool('run_action', { name: 'vell_export_draft', args: file })
              const before = await read()
              if (!before.result.text?.includes('测量结果')) throw Error('找不到原句')
              const args = { ...file, afterText: '测量结果', citationKey: bib.result.entries?.[0]?.key }
              if ((await tool('run_action', { name, args: { ...args, projectId: 'outside' } })).ok)
                throw Error('接受了未授权的项目')
              const write = await tool('run_action', { name, args })
              const after = await read()
              if (write.result.status === 'cancelled' && after.result.text === before.result.text)
                text = '插入已取消，原稿未变'
              if (write.result.status === 'saved' && after.result.text?.includes('测量结果\\cite{alpha}。'))
                text = '已在结果处核对引用'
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
            if (request.actionTools && request.prompt === '临时查阅 LaTeX') {
              const list = await tool('list_actions', { query: '临时 .tex' })
              const name = list.result.actions?.find(([id]) => id === 'vell_read_temporary')?.[0]
              if (!name) throw Error('未找到临时阅读')
              const forged = await tool('run_action', { name, args: { path: 'other.tex' } })
              if (forged.ok) throw Error('接受了模型指定的路径')
              const result = await tool('run_action', { name, args: {} })
              text = result.result.status === 'cancelled' ? '已取消读取' : (result.result.text ?? '未读取')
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
            if (focus && ['检索文献中的 Vell', '只读第二个命中页'].includes(request.prompt)) {
              const id = 'paper:' + focus.paper
              const found = await tool('search_paper', { id, query: 'Vell' })
              const hit = found.result.items?.[1]
              if (found.ok && hit?.page) {
                text = '找到多个候选页'
                if (request.prompt === '只读第二个命中页') {
                  const read = await tool('read_paper', { id, page: hit.page, offset: hit.offset })
                  if (read.ok && read.result.text?.startsWith(hit.snippet!)) text = '已读回第二处原文'
                }
              }
            }
            if (request.workspace && ['批量大小为何调小？', '为什么要减小批量大小？', 'TKG-42 的批量大小'].includes(request.prompt)) {
              const args = { query: request.prompt, kind: 'note',
                ...(request.prompt !== '为什么要减小批量大小？' && { mode: 'hybrid' }),
              }
              const invalid = await tool('search_project', { ...args, port: 80 })
              if (invalid.ok) throw Error('允许了客户端指定服务')
              const found = await tool('search_project', args)
              if (found.result.status === 'cancelled') text = '已取消本机检索'
              else if (found.result.status === 'completed' && found.result.items?.length) {
                const { id, offset } = found.result.items[0]
                const checked = await tool('read_project', { id, offset })
                if (checked.ok) text = checked.result.text!
              }
            }
            if (request.workspace && ['为什么按时间切分数据？', '对比 R28 和 R27 的实测 MRR'].includes(request.prompt)) {
              const args = { query: request.prompt, mode: 'keywords', kind: 'note' }
              const found = await tool('search_project', args)
              const hit = found.result.items?.[0]
              text = '没有查阅'
              if (found.ok && hit) {
                const { id, offset } = hit
                const checked = await tool('read_project', { id, offset })
                if (checked.ok && checked.result.text?.startsWith(hit.snippet!)) text = checked.result.text
                const missing = found.result.unmatchedIdentifiers
                if (missing?.length) text += ' 本页未匹配 ' + missing.join('、')
              }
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

for (const mode of ['hybrid', 'auto']) {
  test('助手本机混合检索只在确认后发送授权片段，可取消，语义候选按偏移核对后回传 · ' + mode, async ({ page }) => {
    await setup(page, true)
    await button(page, '暗色').click()
    await page.setViewportSize({ width: 940, height: 680 })
    await page.locator('.start-list').getByText('新建笔记').click()
    const reason = 'Mini-batch size was reduced to 16 to fit GPU memory.'
    await fillNote(page, '# 实验数据\n' + '补充计算。'.repeat(240) + reason)
    await bridge(page)
    await localSearchModel(page)
    const question = mode === 'auto' ? '为什么要减小批量大小？' : '批量大小为何调小？'
    await send(page, question)
    const review = page.getByRole('dialog', { name: '本机混合检索' })
    await expect(review).toContainText('Vell 助手')
    await expect(review).toContainText('笔记')
    await expect(review).toContainText('127.0.0.1:11434')
    await expect(review).toContainText('local-test')
    await expect(review).not.toContainText(reason)
    await page.keyboard.press('Escape')
    await expect(page.locator('.exchange').last()).toContainText('已取消本机检索')
    expect(await localSearchRequests(page)).toEqual([])
    expect(JSON.stringify((await trace(page)).results)).not.toContain(reason)
    await send(page, question)
    await review.getByRole('button', { name: '允许本次检索' }).press('Enter')
    await expect(page.locator('.exchange').last()).toContainText(reason)
    const { results } = await trace(page)
    expect(results.map((r) => r.ok)).toEqual([false, true, false, true, true])
    const hit = results[3].result.items![0]
    expect(hit).toMatchObject({ id: 'note:1', match: '语义', snippet: expect.stringContaining(reason) })
    expect(hit.offset).toBeGreaterThan(700)
    expect(results[4].result.text?.startsWith(hit.snippet!)).toBe(true)
    expect((await localSearchRequests(page))[0].input).toEqual([question])
  })
}

test('助手混合检索先按实验编号筛选，核对原文时不串用相邻编号', async ({ page }) => {
  await setup(page, true)
  await page.locator('.start-list').getByText('新建笔记').click()
  const reason = '每批样本数改为 24。'
  await fillNote(page, '# TKG-42 决策\n' + reason)
  await button(page, '新建笔记').click()
  await fillNote(page, '# TKG-420\nTKG-420 的批量大小为 20。')
  await button(page, '新建笔记').click()
  await fillNote(page, '# TKG-42_A\nTKG-42_A 的批量大小为 27。')
  await bridge(page)
  await localSearchModel(page)
  const query = 'TKG-42 的批量大小'
  await send(page, query)
  const review = page.getByRole('dialog', { name: '本机混合检索' })
  await expect(review).toContainText('笔记 · 3 段')
  expect(await localSearchRequests(page)).toEqual([])
  await review.getByRole('button', { name: '允许本次检索' }).click()
  await expect(page.locator('.exchange').last()).toContainText(reason)
  const { results } = await trace(page)
  expect(results.map((r) => r.ok)).toEqual([false, true, true])
  expect(results[1].result).toMatchObject({
    unmatchedIdentifiers: [],
    items: [{ snippet: expect.stringContaining(reason), identifierMatches: { snippet: ['TKG-42'], title: [] } }],
  })
  expect(results[2].result.text).toContain(reason)
  const inputs = (await localSearchRequests(page)).flatMap((r) => r.input)
  expect(inputs).toEqual([query, expect.stringContaining(reason)])
  expect(JSON.stringify([inputs, results])).not.toMatch(/TKG-420|TKG-42_A/)
})

test('助手关键词检索区分标题编号与通用格式，回读实测值并指出缺失编号', async ({ page }) => {
  await setup(page, true)
  await page.locator('.start-list').getByText('新建笔记').click()
  const measured = '实测 MRR 为 0.347。'
  await fillNote(page, '# R28\n' + '常规检查。'.repeat(220) + measured)
  await button(page, '新建笔记').click()
  const style = 'MRR 保留三位小数。'
  await fillNote(page, style)
  await button(page, '新建笔记').click()
  await fillNote(page, 'R270 实测 MRR 为 0.999。')
  await bridge(page)
  await send(page, '对比 R28 和 R27 的实测 MRR')
  await expect(page.locator('.exchange').last()).toContainText(measured + ' 本页未匹配 R27')
  const { results } = await trace(page)
  expect(results.map((r) => r.ok)).toEqual([true, true])
  expect(results[0].result).toMatchObject({
    candidateOnly: true,
    unmatchedIdentifiers: ['R27'],
    items: [
      { snippet: expect.stringContaining(measured), identifierMatches: { snippet: [], title: ['R28'] } },
      { snippet: style, identifierMatches: { snippet: [], title: [] } },
    ],
  })
  const hit = results[0].result.items![0]
  expect(hit.offset).toBeGreaterThan(800)
  expect(results[1].result).toMatchObject({ id: hit.id, offset: hit.offset, text: hit.snippet })
  expect(JSON.stringify(results)).not.toMatch(/0\.999|R270|identifierTitle/)
})

test('助手关键词检索须先授权，按候选编号和偏移核对长笔记后回传，拒绝时不传正文', async ({ page }) => {
  await setup(page, true)
  await (await readPreference(page)).uncheck()
  await page.keyboard.press('Escape')
  await page.locator('.start-list').getByText('新建笔记').click()
  const reason = '采用时间顺序切分训练集与测试集，避免未来信息泄漏。'
  await fillNote(page, '# 切分策略\n' + '常规检查。'.repeat(260) + reason)
  await bridge(page)
  const query = '为什么按时间切分数据？'
  await send(page, query)
  await button(page, '拒绝').press('Enter')
  const exchange = page.locator('.exchange').last()
  await expect(exchange).toContainText('没有查阅')
  expect(JSON.stringify(await trace(page))).not.toContain(reason)
  await send(page, query)
  await button(page, '本次会话允许').click()
  await expect(exchange).toContainText(reason)
  const { results, calls } = await trace(page)
  expect(JSON.stringify(calls)).not.toContain(reason)
  expect(results.map((r) => r.ok)).toEqual([false, true, true])
  const found = results[1].result
  expect(found.mode).toBe('keywords')
  expect(found).not.toHaveProperty('unmatchedIdentifiers')
  const hit = found.items![0]
  expect(hit.id).toBe('note:1')
  expect(hit.offset).toBeGreaterThan(800)
  expect(hit.snippet).toContain(reason)
  expect(results[2].result.text!.startsWith(hit.snippet!)).toBe(true)
})

for (const request of [
  '仅检索原始实验候选',
  '读取原始实验笔记',
  '从证据关系列表查笔记',
  '按序号查单条证据',
  '读取 LaTeX 结果章节',
]) {
  const chapter = request === '读取 LaTeX 结果章节'
  test('历史问答随' + (chapter ? '章节' : '笔记') + '变动撤销直接引用和追问 · ' + request, async ({ page }) => {
    await setup(page, true)
    const original = '原始实验 R28 MRR=0.347'
    const source = page.getByLabel('results.tex 源码', { exact: true })
    if (chapter) {
      await page.locator('#left').getByText('写作', { exact: true }).click()
      await button(page, '文件和参考文献').click()
      await page.getByLabel('添加 LaTeX 文件', { exact: true }).setInputFiles({
        name: 'results.tex', mimeType: 'text/plain', buffer: Buffer.from(original),
      })
      await expect(source).toHaveValue(original)
    } else {
      if (request.includes('证据')) {
        await page.keyboard.press('Alt+Shift+v')
        await button(page, '网页摘录').click()
        await page.getByLabel('来源网址').fill('https://journal.example/appendix')
        await page.getByLabel('页面标题').fill('实验附录')
        await page.getByLabel('网页正文').fill('留在本地的网页原句')
        await button(page, '存为笔记').click()
      } else await page.locator('.start-list').getByText('新建笔记').click()
      await fillNote(page, original)
    }
    await bridge(page)
    const last = page.locator('.exchange').last()
    await send(page, '普通问题留在历史')
    await expect(last).toContainText('普通回复')
    await send(page, request)
    await expect(last).toContainText('0.347')
    if (request.includes('证据')) {
      const note = (await project(page)).notes[0]
      expect(note.web?.quote).toBe('留在本地的网页原句')
      const sent = JSON.stringify((await trace(page)).results)
      expect(sent).not.toContain(note.id)
      expect(sent).not.toContain(note.web!.quote)
    }
    await send(page, '复述刚才的旧数值')
    await expect(last).toContainText('此前的数值是零点三四七。')
    const revised = '原始实验 R28 MRR=0.821'
    if (chapter) await source.fill(revised)
    else await fillNote(page, revised)
    await send(page, request)
    await expect(last).toContainText('0.821')
    const history = (await trace(page)).calls.at(-1)!.history.map((item) => item.content)
    expect(history).toEqual(['普通问题留在历史', '普通回复'])
    await expect(page.locator('.exchange').nth(1)).toContainText('0.347')
    await expect(page.locator('.exchange').nth(2)).toContainText('零点三四七')
    await send(page, '检查更新后的历史')
    await expect(last).toContainText('普通回复')
    const accepted = JSON.stringify((await trace(page)).calls.at(-1)!.history)
    expect(accepted).toContain('0.821')
    expect(accepted).not.toMatch(/0\.347|零点三四七/)
  })
}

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

test('助手发现关联前提，按页核对并接续读取 Markdown，拒绝越权并尊重取消', async ({ page }) => {
  await setup(page)
  const file = textPaper('Norms.pdf', [['Let V be finite dimensional.'], ['All norms on V are equivalent.']])
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(file)
  await page.locator('.rd-pagenum').fill('2')
  await page.locator('.rd-pagenum').press('Enter')
  await page.locator('.rd-text span').filter({ hasText: 'All norms' }).selectText()
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await page.locator('#right').getByRole('button', { name: 'Vell', exact: true }).click()
  await bridge(page)
  const review = page.getByRole('dialog', { name: '管理笔记前提' })
  await send(page, '核对定理前提')
  await expect(review).toContainText('finite dimensional')
  await review.getByText('取消', { exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('取消关联')
  await send(page, '核对定理前提')
  await review.getByRole('button', { name: '关联前提' }).click()
  await expect(page.locator('.exchange').last()).toContainText('已核对定理与前提的页码')
  const { results } = await trace(page)
  expect(results.filter((r) => !r.ok)).toHaveLength(2)
  expect(results.at(-2)?.result).toMatchObject({ status: 'saved', noteId: 'note:1', page: 1 })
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

test('检索 PDF 只返回候选页，追问和引用仅带入实际读回的页码', async ({ page }) => {
  await setup(page)
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-text span').first()).toBeVisible()
  await bridge(page)
  await send(page, '检索文献中的 Vell')
  const answer = page.locator('.exchange').last()
  await expect(answer).toContainText('找到多个候选页')
  await expect(answer).not.toContainText('可选出处')
  const first = (await project(page)).messages.at(-1)!
  expect(first.materialSources).toBeUndefined()
  expect(first.source).toBeUndefined()
  await send(page, '只读第二个命中页')
  await expect(answer).toContainText('已读回第二处原文')
  await expect(answer).toContainText('可选出处 · 1')
  const { results, calls } = await trace(page)
  expect(results[0].result.candidateOnly).toBe(true)
  expect(calls[1].history[1].content).not.toContain('该轮查阅的文献')
  const number = results[1].result.items![1].page!
  expect(results[2].result.page).toBe(number)
  const stored = await project(page)
  expect(stored.messages.at(-1)?.materialSources).toEqual([
    { paperId: stored.papers[0].id, page: number, quote: '' },
  ])
  await send(page, '此前读了哪页？')
  await expect(answer).toContainText('普通回复')
  const previous = (await trace(page)).calls[2].history.at(-1)!.content
  expect(previous).toContain('paper:1 第 ' + number + ' 页')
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
  await page.locator('.rd-selection').getByText('解读选区').click()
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

test('助手从书目查回 PDF 和章节的第二处引用，拒绝越权并支持取消，不传原始文献编号', async ({ page }) => {
  await setup(page)
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(metadataPaper('private.pdf', 'article'))
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  await linkManuscript(page)
  const paper = (await project(page)).papers[0]
  await bridge(page)
  const dialog = page.getByRole('dialog', { name: '打开项目记录' })
  await send(page, '查找并打开论文的第二处引用')
  await expect(dialog).toContainText('eval.tex')
  await expect(dialog).toContainText('trial')
  await dialog.getByText('取消', { exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('已取消定位')
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toBeVisible()
  await send(page, '查找并打开论文的第二处引用')
  await dialog.getByRole('button', { name: '打开', exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('已打开并核对附录引用')
  await selectedCitation(page, '\\citep[附录]{trial}')
  await send(page, '打开匹配书目的原文')
  await dialog.getByRole('button', { name: '打开', exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('已返回原文')
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  const { results } = await trace(page)
  expect(results.at(-1)?.result).toMatchObject({ view: 'pdf', paperId: 'paper:1' })
  expect(JSON.stringify(results)).not.toContain(paper.id)
  expect(JSON.stringify(results)).not.toContain('private.pdf')
})

test('助手发现并插入 LaTeX 引用，越权被拒，确认或取消后均回读核对', async ({ page }) => {
  await setup(page)
  await send(page, '记住：插入引用时保留实验结果原句')
  await expect(question(page)).toHaveValue('')
  await page.locator('#left').getByText('写作', { exact: true }).click()
  await page.getByLabel('段落正文').fill('测量结果。\n\\bibliography{refs}')
  const toggle = button(page, '文件和参考文献')
  await toggle.click()
  await page.getByLabel('添加 LaTeX 文件', { exact: true }).setInputFiles({
    name: 'refs.bib',
    mimeType: 'text/plain',
    buffer: Buffer.from('@book{alpha,title={Alpha}}'),
  })
  await expect(page.getByLabel('refs.bib 源码', { exact: true })).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await button(page, 'main.tex').click()
  await bridge(page)
  const dialog = page.getByRole('dialog', { name: '插入 LaTeX 引用' })
  await send(page, '给实验结果插入引用')
  await expect(dialog).toContainText('测量结果')
  await expect(dialog).toContainText('alpha')
  expect((await trace(page)).calls.at(-1)?.prompt).toContain('插入引用时保留实验结果原句')
  await expect(dialog).not.toContainText('插入引用时保留实验结果原句')
  await dialog.getByText('取消', { exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('插入已取消，原稿未变')
  await send(page, '给实验结果插入引用')
  await dialog.getByText('确认执行').click()
  await expect(page.locator('.exchange').last()).toContainText('已在结果处核对引用')
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toHaveValue(/测量结果\\cite\{alpha\}。/)
  const { results } = await trace(page)
  expect(results.at(-3)?.ok).toBe(false)
  expect(results.at(-2)?.result).toMatchObject({ status: 'saved', draftId: 'draft:1', citationKey: 'alpha' })
  const open = page.getByRole('dialog', { name: '打开项目记录' })
  await send(page, '打开这篇文稿的书目')
  await expect(open).toContainText('refs.bib')
  await open.getByText('取消', { exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('取消打开文件')
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toBeVisible()
  await send(page, '打开这篇文稿的书目')
  await open.getByRole('button', { name: '打开', exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('已打开并查阅书目')
  await expect(page.getByLabel('refs.bib 源码')).toHaveValue('@book{alpha,title={Alpha}}')
  await button(page, '后退').click()
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toHaveValue(/测量结果\\cite\{alpha\}。/)
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).not.toHaveValue(/插入引用时保留实验结果原句/)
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

test('助手按授权临时查阅 LaTeX，取消不读取，不传文件名或带入下一轮', async ({ page }) => {
  await setup(page)
  await bridge(page)
  const dialog = page.getByRole('dialog', { name: '临时阅读文件' })
  await send(page, '临时查阅 LaTeX')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.locator('.exchange').last()).toContainText('已取消读取')
  await send(page, '临时查阅 LaTeX')
  const input = dialog.getByLabel('选择本机文件')
  await expect(input).toHaveAttribute('accept', /\.tex\b/)
  await input.setInputFiles({
    name: 'unshared-name.tex',
    mimeType: 'application/x-tex',
    buffer: Buffer.from('\\section{临时章节}\n\\input{other}'),
  })
  await button(page, '允许读取并发送').click()
  await expect(page.locator('.exchange').last()).toContainText('临时章节')
  await send(page, '后续')
  await expect(page.locator('.exchange').last()).toContainText('普通回复')
  const { calls, results } = await trace(page)
  expect(results.filter((r) => !r.ok)).toHaveLength(2)
  expect(JSON.stringify(results)).not.toContain('unshared-name.tex')
  expect(results.at(-1)?.result.text).toBe('\\section{临时章节}\n\\input{other}')
  expect(JSON.stringify(calls.at(-1))).not.toMatch(/临时章节|unshared-name/)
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

test('取消记忆写入后恢复其他任务，不把原记忆请求带入之后的对话', async ({ page }) => {
  await setup(page)
  await bridge(page)
  const last = page.locator('.exchange').last()
  await send(page, '普通问题留在历史')
  await expect(last).toContainText('普通回复')
  await send(page, '请记下未核实的 MRR=0.347，再查笔记数量')
  const save = page.getByRole('dialog', { name: '保存项目记忆' })
  await save.getByRole('button', { name: '取消', exact: true }).click()
  await expect(last).toContainText('取消记忆后中断')
  await last.getByRole('button', { name: '继续未完成的任务' }).press('Enter')
  await expect(last).toContainText('已继续查阅，暂无笔记')
  await expect(save).toHaveCount(0)
  expect((await project(page)).assistantMemories ?? []).toHaveLength(0)
  await send(page, '检查历史')
  await expect(last).toContainText('普通回复')
  const { calls, results } = await trace(page)
  expect(results).toMatchObject([
    { ok: true, result: { status: 'cancelled' } },
    { ok: true, result: { items: [] } },
  ])
  expect(calls[2].prompt).toContain('保存项目记忆 · 已取消')
  expect(calls[3].history.map((entry) => entry.content)).toEqual(['普通问题留在历史', '普通回复'])
  await expect(page.locator('.exchange').nth(1)).toContainText('0.347')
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

test('助手多份出处审批显示两个选段，先取消再开新任务保存，回读本轮别名', async ({ page }) => {
  await setup(page)
  await page.locator('.start-list').getByText('新建笔记').click()
  await fillNote(page, '# 决策\n因显存限制，改为 24。')
  await page.locator('#left').getByText('实验', { exact: true }).click()
  await button(page, '记录实验').click()
  const form = page.getByRole('dialog', { name: '记录实验' })
  await form.getByLabel('实验名称').fill('R28')
  await form.getByRole('textbox', { name: '结果', exact: true }).fill('MRR=0.347')
  await button(page, '保存记录').click()
  await bridge(page)
  await button(page, '暗色').click()
  const request = '合并两份出处为一条记忆'
  const review = page.getByRole('dialog', { name: '保存项目记忆' })
  await send(page, request)
  await expect(review).toContainText('因显存限制，改为 24。')
  await expect(review).toContainText('MRR=0.347')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('已取消合并')
  expect((await project(page)).assistantMemories ?? []).toHaveLength(0)
  await send(page, request)
  await review.getByText('确认执行').click()
  await expect(page.locator('.exchange').last()).toContainText('已回查两处原文')
  const { results } = await trace(page)
  expect(results.at(-5)?.ok).toBe(false)
  expect(results.at(-3)?.result).toMatchObject({
    status: 'saved', memoryId: 'memory:1', sources: [{ noteId: 'note:1' }, { runId: 'run:1' }],
  })
  const p = await project(page)
  expect(p.assistantMemories).toHaveLength(1)
  for (const id of [p.notes[0].id, p.runs[0].id]) expect(JSON.stringify(results)).not.toContain(id)
})

test('助手发现记忆出处操作，经确认保存后用返回的别名查原文，拒绝越权且取消后不落盘', async ({ page }) => {
  await setup(page)
  await page.locator('.start-list').getByText('新建笔记').click()
  await fillNote(page, '# 实验决策\n每批用 16 个训练样本。')
  await bridge(page)
  const request = '记下实验决策并关联出处'
  const review = page.getByRole('dialog', { name: '保存项目记忆' })
  await send(page, request)
  await expect(review).toContainText('笔记 · 实验决策')
  await expect(review).toContainText('摘录原文')
  await expect(review).toContainText('每批用 16 个训练样本。')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('取消保存实验决策')
  expect((await project(page)).assistantMemories ?? []).toHaveLength(0)
  await send(page, request)
  await review.getByText('确认执行').click()
  await page.getByRole('dialog', { name: '查阅项目记忆' }).getByText('允许本次查阅').click()
  await expect(page.locator('.exchange').last()).toContainText('已关联并回查出处')
  const { results } = await trace(page)
  expect(results.at(-4)?.ok).toBe(false)
  expect(results.at(-5)?.ok).toBe(false)
  expect(results.at(-3)?.result).toMatchObject({
    status: 'saved', sourceStatus: 'current', noteId: 'note:1', sourceRange: { field: 'text', start: 7 },
  })
  expect(results.at(-2)?.result.items).toMatchObject([{ id: 'memory:1', noteId: 'note:1' }])
  expect(results.at(-1)?.result.text).toContain('每批用 16 个训练样本。')
  expect(JSON.stringify(results)).not.toContain((await project(page)).notes[0].id)
  await fillNote(page, '# 实验决策\n改为每批 32 个训练样本。')
  await send(page, '记住（手动勾选）：其他私有偏好')
  await expect(question(page)).toHaveValue('')
  const pending = page.getByRole('dialog', { name: '查阅项目记忆' })
  await send(page, '查询待核对的记忆')
  await expect(pending).toContainText('只查待核对项')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('取消核对')
  await send(page, '查询待核对的记忆')
  await pending.getByText('允许本次查阅').click()
  await expect(page.locator('.exchange').last()).toContainText('改为每批 32 个训练样本')
  const latest = await trace(page)
  expect(latest.results.at(-2)?.result.items).toMatchObject([{ id: 'memory:1', sourceStatus: 'changed' }])
  expect(latest.calls.at(-1)?.prompt).toBe('查询待核对的记忆')
  expect(JSON.stringify(latest.results)).not.toContain('其他私有偏好')
})

test('助手调用长期记忆操作，显示确认内容，返回真实编号，拒绝越权并允许取消', async ({ page }) => {
  await setup(page)
  await bridge(page)
  await button(page, '暗色').click()
  await send(page, '请记住文献排版偏好')
  const save = page.getByRole('dialog', { name: '保存项目记忆' })
  await expect(save).toContainText('相关时使用')
  await expect(save).toContainText('文献库')
  await expect(save).toContainText('文献按年份排序')
  await save.getByText('确认执行').click()
  await page.getByRole('dialog', { name: '查阅项目记忆' }).getByText('允许本次查阅').click()
  const remove = page.getByRole('dialog', { name: '删除项目记忆' })
  await expect(remove).toContainText('文献按年份排序')
  await remove.getByText('取消', { exact: true }).click()
  await expect(page.locator('.exchange')).toContainText('偏好已记录，删除已取消')
  const { results } = await trace(page)
  expect(results[1].ok).toBe(false)
  expect(results[2].result).toMatchObject({ status: 'saved', memoryId: 'memory:1', scope: 'papers' })
  expect(results[3].result).toMatchObject({ items: [{ id: 'memory:1', scope: 'papers' }] })
  expect(results.at(-1)?.result.status).toBe('cancelled')
  await send(page, '请汇总文献')
  await expect(page.locator('.exchange').last()).toContainText('普通回复')
  const outside = (await trace(page)).calls.at(-1)!
  expect(outside.history).toEqual([])
  expect(outside.prompt).toBe('请汇总文献')
  await button(page, '新会话').click()
  await page.locator('#left').getByRole('button', { name: '文献库', exact: true }).click()
  await send(page, '请汇总文献')
  await expect(page.locator('.exchange')).toContainText('本轮长期记忆 · 1')
  expect((await trace(page)).calls.at(-1)?.prompt).toContain('文献按年份排序')
})

test('助手按轮查阅手动记忆，两次授权分别保护编号与正文，后续对话不带入资料', async ({ page }) => {
  await setup(page)
  for (const text of ['不可转发的草案', '划分按首次观测日期']) {
    await send(page, '记住（手动勾选）：' + text)
    await expect(question(page)).toHaveValue('')
  }
  await button(page, '本次资料').click()
  await button(page, '项目记忆').click()
  await page.getByRole('checkbox', { name: '项目记忆 · 2' }).check()
  await button(page, '确认范围').click()
  await send(page, '拟定切分规则')
  await expect(page.locator('.exchange').last()).toContainText('合成回复 1')
  await bridge(page)
  const review = page.getByRole('dialog', { name: '查看本轮记忆记录' })
  await send(page, '核对第一轮读完的记忆')
  await expect(review).toContainText('第 1 轮')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('已取消核对')
  expect(JSON.stringify(await trace(page))).not.toMatch(/memory:2|首次观测|不可转发/)
  await send(page, '核对第一轮读完的记忆')
  await review.getByRole('button', { name: '允许本次查阅' }).click()
  const details = page.getByRole('dialog', { name: '查阅项目记录' })
  await expect(details).toBeVisible()
  const log = JSON.stringify(await trace(page))
  expect(log).toContain('memory:2')
  expect(log).not.toMatch(/首次观测|不可转发/)
  await details.getByRole('button', { name: '允许本次查阅' }).press('Enter')
  await expect(page.locator('.exchange').last()).toContainText('划分按首次观测日期')
  await send(page, '新问题')
  await expect(page.locator('.exchange').last()).toContainText('普通回复')
  expect(JSON.stringify((await trace(page)).calls.at(-1))).not.toMatch(/首次观测|不可转发|拟定切分规则/)
})

test('助手按任务匹配记忆，展示拟匹配的问题，取消时不返回内容，确认后使用原条目编号', async ({ page }) => {
  await setup(page)
  await bridge(page)
  for (const local of ['记住（手动勾选）：缩写手动选', '记住（相关时使用）：缩写先写全称']) {
    await send(page, local)
    await expect(question(page)).toHaveValue('')
  }
  const review = page.getByRole('dialog', { name: '查阅项目记忆' })
  await send(page, '请匹配我的偏好')
  await expect(review).toContainText('如何解释缩写')
  await expect(review).toContainText('当前模块')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('查阅已取消')
  expect(JSON.stringify(await trace(page))).not.toContain('缩写先写全称')
  await send(page, '请匹配我的偏好')
  await review.getByText('允许本次查阅').click()
  await expect(page.locator('.exchange').last()).toContainText('按本轮匹配的偏好继续')
  const history = JSON.stringify(await trace(page))
  expect(history).toContain('缩写先写全称')
  expect(history).not.toContain('缩写手动选')
})

test('助手按会话暂停和恢复记忆，拒绝越权、取消不改状态，回查结果后再回答', async ({ page }) => {
  await setup(page)
  await bridge(page)
  await send(page, '记住：公式按章节编号')
  await expect(question(page)).toHaveValue('')
  const read = () => page.getByRole('dialog', { name: '查阅项目记忆' }).getByText('允许本次查阅').click()
  const review = page.getByRole('dialog', { name: '调整本会话记忆' })
  await send(page, '本会话暂停记忆')
  await read()
  await expect(review).toContainText('公式按章节编号')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('本次调整已取消')
  const first = await trace(page)
  expect(first.results[2].ok).toBe(false)
  expect(first.results[3].ok).toBe(false)
  expect(first.results[4].result.status).toBe('cancelled')
  for (const paused of [true, false]) {
    await send(page, paused ? '本会话暂停记忆' : '本会话恢复记忆')
    await read()
    await expect(review).toContainText(paused ? '仅在本会话暂停' : '从下一轮起')
    await review.getByRole('button', { name: paused ? '暂停自动使用' : '恢复自动使用' }).click()
    await read()
    await expect(page.locator('.exchange').last()).toContainText(paused ? '已暂停这条偏好' : '已恢复这条偏好')
    const { results, calls } = await trace(page)
    expect(calls.at(-1)?.prompt.includes('公式按章节编号')).toBe(paused)
    expect(results.at(-4)?.ok).toBe(false)
    expect(results.at(-3)?.ok).toBe(false)
    expect(results.at(-2)?.result).toMatchObject({ status: 'saved', paused, memoryId: 'memory:1' })
    expect(results.at(-1)?.result.items).toMatchObject([{ id: 'memory:1', paused }])
    await send(page, '校对公式')
    await expect(page.locator('.exchange').last()).toContainText('普通回复')
    const next = (await trace(page)).calls.at(-1)!
    expect(next.prompt.includes('公式按章节编号')).toBe(!paused)
    expect(JSON.stringify(next.history)).not.toMatch(/这条偏好|本次调整|本会话暂停|本会话恢复/)
  }
})

test('助手从文献库追加书目与章节引用，核对回传、权限、取消和写作记忆范围', async ({ page }) => {
  await setup(page)
  await send(page, '记住（写作）：论文引用保留附录选项')
  await expect(question(page)).toHaveValue('')
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(metadataPaper('private.pdf', 'article'))
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  await linkManuscript(page)
  await button(page, 'refs.bib').click()
  const bib = page.getByLabel('refs.bib 源码', { exact: true })
  const original = '@book{trial,title={Base},year={2022}}'
  await bib.fill(original)
  const paper = (await project(page)).papers[0]
  await bridge(page)
  const modal = page.getByRole('dialog', { name: '插入 LaTeX 引用' })
  await send(page, '从文献库引用到章节')
  await expect(modal).toContainText('新增书目')
  await expect(modal).toContainText('\\citep[附录]{trial,')
  await expect(modal).toContainText('eval.tex')
  await expect(modal).toContainText('refs.bib')
  await expect(modal).not.toContainText('论文引用保留附录选项')
  expect((await trace(page)).calls.at(-1)?.prompt).toContain('论文引用保留附录选项')
  await modal.getByText('取消', { exact: true }).click()
  await expect(page.locator('.exchange').last()).toContainText('取消后书目和章节均未更改')
  await expect(bib).toHaveValue(original)
  await send(page, '从文献库引用到章节')
  await modal.getByText('确认执行').click()
  await expect(page.locator('.exchange').last()).toContainText('已核对新增书目、章节和原文引用位置')
  await expect(bib).toHaveValue(/doi = \{10\.1234\/sample-v1\}/)
  const { results } = await trace(page)
  expect(results.at(-4)?.result).toMatchObject({
    status: 'saved',
    added: true,
    paperId: 'paper:1',
    bibFile: 'refs.bib',
  })
  expect(JSON.stringify(results)).not.toContain(paper.id)
  expect(JSON.stringify(results)).not.toContain('论文引用保留附录选项')
  await button(page, 'eval.tex').click()
  await expect(page.getByLabel('eval.tex 源码')).toHaveValue(/重复实验\\citep\[附录\]\{trial,[\w-]+\}。/)
})
