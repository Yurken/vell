import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { expectNote } from './noteEditor'
import { button, send } from './assistantFixture'
import { setupShortcut } from './shortcutHost'
import { metadataPaper } from './metadataPaper'
import { texHost } from './texHost'
import { diagramReference } from './diagramReference'

async function setup(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener('test-workspace-start', () => {
      type Callback = (payload: object) => void
      type Channel = { onmessage: Callback }
      type Bridge = { invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown> }
      const ipc = (window as unknown as { __TAURI_INTERNALS__: Bridge }).__TAURI_INTERNALS__
      const original = ipc.invoke.bind(ipc)
      let host: Channel | undefined
      let approval: ((approved: boolean) => void) | undefined
      window.addEventListener('test-mcp-call', (e) =>
        host?.onmessage({ id: 'rpc', session: 'live', message: (e as CustomEvent).detail }),
      )
      const pdfs = new Map<string, unknown>()
      ipc.invoke = async (cmd, args) => {
        if (cmd === 'mcp_listen') {
          host = args.requests as Channel
          return { session: 'live', url: 'http://127.0.0.1:9999/mcp', token: 'test-token' }
        }
        if (cmd === 'mcp_stop') {
          host = undefined
          return
        }
        if (cmd === 'mcp_reply') {
          window.dispatchEvent(new CustomEvent('test-mcp-reply', { detail: args.response }))
          return
        }
        if (cmd === 'check_app_update') {
          const first = !sessionStorage.getItem('checked-update')
          sessionStorage.setItem('checked-update', '1')
          return { status: 'available', currentVersion: '1.0.0', latestVersion: '1.1.0', canInstall: first,
            deltaBytes: first ? 1048576 : null, fullBytes: first ? 8388608 : null,
            notes: '版本说明', releaseUrl: 'https://github.com/Yurken/vell/releases/tag/v1.1.0',
            downloadUrl: 'https://github.com/Yurken/vell/releases/download/v1.1.0/Vell-v1.1.0-macOS-arm64.zip' }
        }
        if (cmd === 'export_package' && args instanceof Uint8Array && args[0] === 137 && args[1] === 80) {
          const png = new DataView(args.buffer, args.byteOffset, args.byteLength)
          sessionStorage.setItem('exported-png', png.getUint32(16) + 'x' + png.getUint32(20))
          return true
        }
        if (cmd === 'open_project_folder') {
          const saved = JSON.parse(sessionStorage.getItem('saved') ?? '{}')
          if (!args.projectId || args.projectId !== saved.active) throw Error('必须先保存')
          const calls = JSON.parse(sessionStorage.getItem('folders') ?? '[]')
          sessionStorage.setItem('folders', JSON.stringify([...calls, args.projectId]))
          return { directories: ['Papers', 'Notes'], files: 2, conflicts: 0 }
        }
        if (cmd === 'store_pdf') {
          pdfs.set('file', args)
          return
        }
        if (cmd === 'read_pdf') return pdfs.get('file')
        if (cmd === 'mcp_connect') {
          const cfg = args.config as { name: string }
          return {
            id: 's',
            name: cfg.name,
            tools: [{ name: 'lookup', description: '文献查找', inputSchema: { type: 'object' } }],
          }
        }
        if (cmd === 'mcp_call') return { content: [{ type: 'text', text: '找到对应文献' }] }
        if (cmd === 'mcp_disconnect') {
          sessionStorage.removeItem('allow')
          return
        }
        if (cmd === 'mcp_allow') {
          sessionStorage.setItem('allow', JSON.stringify(args.tools))
          return
        }
        if (cmd === 'mcp_approve') {
          approval?.(args.allow === true)
          return
        }
        if (cmd === 'start_assistant') {
          const req = args.request as { mcpEnabled?: boolean; prompt: string }
          const emit = (event: object) => (args.onEvent as Channel).onmessage({ ...req, ...event })
          if (req.prompt === '等待完成') {
            emit({ type: 'delta', text: '正在回复' })
            await new Promise<void>((resolve) =>
              window.addEventListener('finish-reply', () => resolve(), { once: true }),
            )
            emit({ type: 'done' })
            return
          }
          if (!req.mcpEnabled) {
            emit({ type: 'error', message: '工具没有授权' })
            return
          }
          return new Promise<void>((resolve) => {
            approval = (ok) => {
              sessionStorage.setItem('decision', JSON.stringify(ok))
              emit(ok ? { type: 'delta', text: '找到对应文献' } : { type: 'error', message: '已拒绝' })
              emit({ type: 'done' })
              resolve()
            }
            emit({
              type: 'mcp_approval',
              id: 'approve',
              server: '文献库',
              tool: 'lookup',
              arguments: { query: '量子点' },
            })
          })
        }
        return original(cmd, args)
      }
    })
  })
  await setupShortcut(page)
}
type Answer = { content?: { text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> }
const call = (page: Page, tool: string, args: object) =>
  page.evaluate(
    ({ tool, args }) =>
      new Promise<Answer>((resolve) => {
        window.addEventListener('test-mcp-reply', (event) => resolve((event as CustomEvent).detail.result), {
          once: true,
        })
        window.dispatchEvent(
          new CustomEvent('test-mcp-call', {
            detail: {
              jsonrpc: '2.0',
              method: 'tools/call',
              id: 1,
              params: { name: 'vell_' + tool, arguments: args },
            },
          }),
        )
      }),
    { tool, args },
  )

async function preferences(page: Page) {
  await button(page, '设置').click()
  await button(page, 'MCP').click()
}
test('MCP 检查应用更新需共享当前项目并本机确认，拒绝自定义来源和直接安装', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(JSON.stringify(await call(page, 'find_actions', { query: '增量更新' }))).toContain('vell_check_update')
  const check = (args = {}) => call(page, 'check_update', { projectId, ...args })
  for (const args of [{ projectId: 'other' }, { install: true }, { url: 'https://other.invalid' }, { delta: true }])
    expect((await check(args)).isError).toBe(true)
  const review = page.getByRole('dialog', { name: '检查 Vell 更新' })
  const cancelled = check()
  await expect(review).toContainText('外部 MCP 客户端')
  await page.keyboard.press('Escape')
  expect((await cancelled).structuredContent?.status).toBe('cancelled')
  expect(await page.evaluate(() => sessionStorage.getItem('checked-update'))).toBeNull()
  const approved = check()
  await review.getByRole('button', { name: '检查更新' }).click()
  expect((await approved).structuredContent).toMatchObject({
    status: 'available', latestVersion: '1.1.0', incremental: true, downloadBytes: 1048576, fullBytes: 8388608,
  })
  const interactive = check({ open: true })
  await review.getByRole('button', { name: '检查更新' }).click()
  expect((await interactive).structuredContent).toMatchObject({ status: 'interactive', incremental: false, downloadBytes: null })
  await expect(button(page, '下载安装包')).toBeVisible()
  await expect(button(page, '安装并重启')).toHaveCount(0)
})

test('MCP 导入和导出 LaTeX，编译需确认且仅在本机显示一次 PDF', async ({ page }) => {
  await setup(page)
  const count = await texHost(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const tools = await call(page, 'find_actions', { module: '写作', query: 'LaTeX' })
  expect(JSON.stringify(tools)).toContain('vell_compile_draft')
  const tex = '\\documentclass[11pt]{ctexart}\n\\title{实验}\n\\begin{document}\\section{结果}测量 $x^2$。\\end{document}'
  const saved = await call(page, 'save_draft', { projectId, tex })
  const draftId = saved.structuredContent?.draftId
  expect(draftId).toBeTruthy()
  const args = { projectId, draftId }
  const source = (await call(page, 'export_draft', args)).structuredContent?.record
  expect(source).toContain('\\section{结果}')
  expect(source).toContain('测量 $x^2$。')
  expect(source).not.toContain('% vell:')
  expect(source).toBe(tex)
  expect((await call(page, 'save_draft', { ...args, tex })).isError).toBe(true)
  const revised = tex.replace('11pt','12pt').replace('测量','\\textbf{测量}')
  const revise = { ...args, tex: revised, expectedTex: tex }
  expect((await call(page, 'save_draft', { ...revise, projectId: 'outside' })).isError).toBe(true)
  expect((await call(page, 'save_draft', revise)).structuredContent?.draftId).toBe(draftId)
  expect((await call(page, 'save_draft', revise)).isError).toBe(true)
  expect((await call(page, 'export_draft', args)).structuredContent?.record).toBe(revised)
  const extra = { ...args, fileName: 'sources.bib', text: '@book{k,title={Sample reference}}' }
  expect((await call(page, 'save_draft_file', extra)).structuredContent?.fileName).toBe('sources.bib')
  expect((await call(page, 'export_draft', { ...args, format:'files' })).structuredContent?.record).toHaveLength(2)
  expect((await call(page, 'export_draft', { ...args, fileName:extra.fileName })).structuredContent?.record).toBe(extra.text)
  expect((await call(page, 'export_draft', { ...args, format:'bibliography' })).structuredContent?.record).toMatchObject({entries:[{key:'k',title:'Sample reference'}]})
  expect((await call(page, 'compile_draft', { ...args, projectId: 'outside' })).isError).toBe(true)
  const approval = page.getByRole('dialog', { name: '编译并预览 LaTeX' })
  const cancel = call(page, 'compile_draft', args)
  await expect(approval).toContainText('外部 MCP 客户端')
  await page.keyboard.press('Escape')
  expect((await cancel).structuredContent?.status).toBe('cancelled')
  expect(await count()).toBe(0)
  const compile = call(page, 'compile_draft', args)
  await approval.getByRole('button', { name: '编译并预览' }).click()
  const result = await compile
  expect(result.structuredContent).toMatchObject({ status: 'compiled', warnings: ['测试排版提示'] })
  expect(JSON.stringify(result)).not.toMatch(/test-local-proof|测量|bytes/)
  const preview = page.getByRole('region', { name: 'LaTeX 编译预览' })
  await expect(preview.getByLabel('排版稿第 1 页')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('LaTeX 源码',{exact:true})).toHaveValue(revised)
  await expect(button(page,'查看书目 k')).toBeVisible()
  expect(await count()).toBe(1)
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('排版稿第 1 页')).toHaveCount(0)
})

test('MCP 核对原文，原位切换译文，拒绝越权或错误位置并支持取消删除', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const list = await call(page, 'find_actions', { module: '阅读', query: '原位翻译' })
  expect(JSON.stringify(list)).toContain('vell_save_line_translation')
  const pdf = metadataPaper('article.pdf', 'v1')
  const upload = await call(page, 'import_pdf', {
    projectId,
    fileName: pdf.name,
    base64: pdf.buffer.toString('base64'),
  })
  const paperId = upload.structuredContent!.paperId
  const source = { paperId, page: 1, quote: 'Anchored evidence v1' }
  const args = { projectId, source, language: '中文', text: '已定位的证据' }
  const save = (fields: object) => call(page, 'save_line_translation', { ...args, ...fields })
  expect((await save({ projectId: 'other' })).isError).toBe(true)
  expect((await save({ source: { ...source, quote: 'another phrase' } })).isError).toBe(true)
  expect((await save({ source: { ...source, start: 2, end: 5 } })).isError).toBe(true)
  const saved = await save({})
  expect(saved.structuredContent).toMatchObject({ paperId, text: args.text, hidden: false })
  const translationId = saved.structuredContent!.translationId
  await call(page, 'open', { projectId, view: 'pdf', paperId })
  await expect(page.locator('.rd-line-text')).toHaveText(args.text)
  const edit = (action: string) =>
    call(page, 'set_line_translation', { projectId, paperId, translationId, action })
  expect((await edit('hide')).structuredContent?.hidden).toBe(true)
  await expect(page.locator('.rd-line-text')).toHaveAttribute('data-original', 'true')
  expect((await edit('show')).structuredContent?.hidden).toBe(false)
  await expect(page.locator('.rd-line-text')).toHaveText(args.text)
  await edit('hide')
  const cancel = edit('delete')
  await page.getByRole('dialog', { name: '删除原位译文' }).getByText('取消').click()
  expect((await cancel).structuredContent?.status).toBe('cancelled')
  expect((await call(page, 'list_line_translations', { projectId })).structuredContent).toMatchObject({
    items: [{ id: translationId, hidden: true, text: args.text }],
  })
  const remove = edit('delete')
  await button(page, '删除译文').click()
  expect((await remove).structuredContent?.deleted).toBe(true)
  expect((await call(page, 'list_line_translations', { projectId })).structuredContent?.total).toBe(0)
})
test('共享当前项目导入 PDF，按页核对证据，保存后导航至笔记，锁定撤销共享', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await expect(page.getByLabel('访问权限')).toHaveValue('read')
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(page.getByLabel('访问令牌', { exact: true })).toHaveAttribute('type', 'password')
  await page.keyboard.press('Escape')
  await button(page, 'MCP 共享中 · 读写').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const pdf = readFileSync('docs/vell-research-plan.pdf')
  const size = 750000
  let uploaded: Answer = {}
  for (let start = 0; start < pdf.length; start += size) {
    const next = await call(page, 'import_pdf', {
      projectId,
      ...(start === 0
        ? { fileName: 'sample.pdf' }
        : { uploadId: uploaded.structuredContent?.uploadId, offset: start }),
      base64: pdf.subarray(start, start + size).toString('base64'),
      final: start + size >= pdf.length,
    })
    expect(next.isError, JSON.stringify(next)).not.toBe(true)
    uploaded = next
  }
  const paperId = uploaded.structuredContent!.paperId
  const target = { projectId, paperId, page: 1 }
  const content = (await call(page, 'read_pdf', target)).structuredContent!
  const quote = (content.pages as { text: string }[])[0].text.trim().slice(0, 12)
  expect(quote.length).toBeGreaterThan(0)
  const create = (text: string, selection: string) =>
    call(page, 'save_note', { projectId, text, source: { paperId, page: 1, quote: selection } })
  expect((await create('残缺证据', '错误的不存在引文')).isError).toBe(true)
  const note = await create('带页码的笔记', quote)
  await call(page, 'open', { projectId, view: 'notes', id: note.structuredContent!.noteId })
  await expectNote(page, '带页码的笔记')
  const stored = await page.evaluate(() => sessionStorage.getItem('saved'))
  expect(stored).toContain('带页码的笔记')
  expect(stored).not.toMatch(/test-token|残缺证据/)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('vell-cover'))
  })
  await expect(button(page, 'MCP 共享中 · 读写')).toHaveCount(0)
  await preferences(page)
  await expect(button(page, '开启共享')).toBeVisible()
})

test('粘贴多服务配置后先选中并核对，未确认时不执行本机程序', async ({ page }) => {
  await setup(page)
  await preferences(page)
  await button(page, '外部服务').click()
  await button(page, '粘贴配置').click()
  const json = JSON.stringify(
    {
      mcpServers: {
        remote: { url: 'https://example.org/mcp' },
        archive: { command: '/example/stdio', args: ['--folder', 'My Papers'], env: { LANG: 'zh_CN' } },
      },
    },
    null,
    2,
  )
  await page.getByLabel('MCP 配置 JSON').fill(json)
  await button(page, '填入配置').click()
  await page.getByLabel('选择服务').selectOption({ label: 'archive' })
  await button(page, '填入配置').click()
  await expect(page.getByLabel('程序路径')).toHaveValue('/example/stdio')
  await expect(page.getByLabel('启动参数')).toHaveValue('["--folder","My Papers"]')
  await expect(page.getByLabel('环境变量', { exact: true })).toHaveAttribute('type', 'password')
  await button(page, '显示环境变量').click()
  await expect(page.getByLabel('环境变量', { exact: true })).toHaveValue('{"LANG":"zh_CN"}')
  await expect(button(page, '断开')).toHaveCount(0)
  await button(page, '取消').click()
  await expect(button(page, '添加服务')).toBeVisible()
  await expect(button(page, '断开')).toHaveCount(0)
})

test('连接外部工具后须逐个授权，助手仅在本次确认后调用，断开后不可继续使用', async ({ page }) => {
  await setup(page)
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('local-test')
  await button(page, '保存设置').click()
  await preferences(page)
  await button(page, '外部服务').click()
  await button(page, '粘贴配置').click()
  await page.getByLabel('MCP 配置 JSON').fill(
    JSON.stringify({
      mcpServers: {
        文献库: {
          url: 'http://127.0.0.1:8080/mcp',
          headers: { Authorization: 'Bearer external-test-token' },
        },
      },
    }),
  )
  await button(page, '填入配置').click()
  await expect(page.getByLabel('服务名称')).toHaveValue('文献库')
  await expect(page.getByLabel('服务地址')).toHaveValue('http://127.0.0.1:8080/mcp')
  await expect(page.getByLabel('Bearer 令牌')).toHaveValue('external-test-token')
  await button(page, '连接').click()
  await expect(button(page, '调用')).toHaveCount(0)
  await page.getByLabel('lookup').check()
  await button(page, '调用').click()
  await button(page, '执行一次').click()
  await expect(page.getByLabel('调用结果')).toContainText('找到对应文献')
  await page.keyboard.press('Escape')
  await send(page, '找一篇文献')
  const dialog = page.getByRole('dialog', { name: '允许调用外部工具？' })
  await expect(dialog).toContainText('量子点')
  expect(await page.evaluate(() => sessionStorage.getItem('decision'))).toBeNull()
  await button(page, '允许一次').click()
  await expect(page.getByText('找到对应文献', { exact: true })).toBeVisible()
  await send(page, '换一个题目')
  await expect(dialog).toBeVisible()
  await button(page, '拒绝').click()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('decision'))).toBe('false')
  await button(page, 'MCP 已连接').click()
  await button(page, '断开').click()
  await expect(page.getByLabel('lookup')).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('saved'))).not.toContain('external-test-token')
})

test('MCP 新建和修改画布，查看节点须本机确认，取消不回传内容', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(page.getByLabel('访问令牌', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  const created = await call(page, 'create_diagram', {
    projectId,
    title: '推理过程',
    nodes: ['历史事件', '未来链接'],
    edges: [{ from: 1, to: 2 }],
  })
  const plotId = created.structuredContent?.plotId
  expect(plotId).toBeTruthy()
  const edit = await call(page, 'edit_diagram', {
    projectId,
    plotId,
    canvasWidth: 1430,
    height: 930,
    changes: [
      { node: 1, label: '时序查询' },
      { edge: 1, startPoint: [80, 112], label: '参考' },
    ],
    transform: { action: 'group', nodes: [1, 2] },
  })
  expect(edit.structuredContent?.plotId).toBe(plotId)
  expect(
    (
      await call(page, 'edit_diagram', {
        projectId: 'outside',
        plotId,
        transform: { action: 'remove', nodes: [1] },
      })
    ).isError,
  ).toBe(true)
  const dialog = page.getByRole('dialog', { name: '查看绘图与导图' })
  const cancel = call(page, 'list_visuals', { projectId, kind: 'plot' })
  await expect(dialog).toContainText('外部 MCP 客户端')
  await page.keyboard.press('Escape')
  expect((await cancel).structuredContent).toEqual({ status: 'cancelled' })
  const approved = call(page, 'list_visuals', { projectId, kind: 'plot' })
  await dialog.getByRole('button', { name: '允许查看' }).click()
  expect((await approved).structuredContent?.items).toMatchObject([
    {
      plotId,
      width: 1430,
      height: 930,
      nodes: [
        { label: '时序查询', group: 1 },
        { label: '未来链接', group: 1 },
      ],
      edges: [{ edge: 1, startPoint: [80, 112], to: 2, label: '参考' }],
    },
  ])
  const exportRequest = call(page, 'export_visual', { projectId, plotId, format: 'png_canvas' })
  await page.getByRole('dialog', { name: '导出绘图或导图' }).getByRole('button', { name: '导出' }).click()
  expect((await exportRequest).structuredContent).toMatchObject({ status: 'saved' })
  expect(await page.evaluate(() => sessionStorage.getItem('exported-png'))).toBe('1430x930')
})

test('MCP 切换模型拒绝越权和外部指定，用户可取消，确认后仅回传状态', async ({ page }) => {
  await setup(page)
  for (const name of ['first', 'second']) {
    await openModelSettings(page)
    await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
    await page.getByLabel('模型', { exact: true }).fill(name)
    await button(page, '保存设置').click()
  }
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(page.getByLabel('访问令牌', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  for (const args of [{ projectId: 'other' }, { projectId, model: 'first' }]) {
    expect((await call(page, 'switch_model', args)).isError).toBe(true)
  }
  const dialog = page.getByRole('dialog', { name: '切换模型' })
  const cancel = call(page, 'switch_model', { projectId })
  await expect(dialog).toContainText('外部 MCP 客户端')
  await expect(dialog.getByRole('button', { name: '确认切换' })).toBeDisabled()
  await page.keyboard.press('Escape')
  expect((await cancel).structuredContent).toEqual({ status: 'cancelled' })
  const label = page.locator('.composer .model option:checked')
  await expect(label).toHaveText('本地 · second')
  const sessions = () =>
    page.evaluate(() => {
      const saved = JSON.parse(sessionStorage.getItem('saved')!)
      return saved.projects.map((p: { sessionId: string }) => p.sessionId)
    })
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  const before = await sessions()
  const approved = call(page, 'switch_model', { projectId })
  await dialog.getByLabel('目标模型').selectOption({ label: '本地 · first' })
  await dialog.getByRole('button', { name: '确认切换' }).click()
  const result = (await approved).structuredContent
  expect(result?.status).toBe('switched')
  expect(JSON.stringify(result)).not.toMatch(/first|127.0.0.1/)
  await expect(label).toHaveText('本地 · first')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  expect(await sessions()).toEqual(before)
  await send(page, '等待完成')
  await expect(page.locator('.exchange')).toContainText('正在回复')
  expect((await call(page, 'open_project_folder', { projectId })).isError).toBe(true)
  const schedule = async () => {
    const pending = call(page, 'switch_model', { projectId })
    await dialog.getByLabel('目标模型').selectOption({ label: '本地 · second' })
    await dialog.getByRole('button', { name: '确认切换' }).click()
    expect((await pending).structuredContent?.status).toBe('scheduled')
    await expect(label).toHaveText('下轮 · 本地 · second')
  }
  await schedule()
  const undo = call(page, 'switch_model', { projectId })
  await dialog.getByLabel('目标模型').selectOption({ label: '撤销切换' })
  await dialog.getByRole('button', { name: '确认撤销' }).click()
  expect((await undo).structuredContent?.status).toBe('cancelled')
  await expect(label).toHaveText('本地 · first')
  await schedule()
  await page.evaluate(() => window.dispatchEvent(new Event('finish-reply')))
  await expect(label).toHaveText('本地 · second')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  expect(await sessions()).toEqual(before)
})

test('当前项目的英文目录可从项目概览和授权 MCP 打开，拒绝越权路径和取消', async ({ page }) => {
  await setup(page)
  const calls = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('folders') ?? '[]'))
  const open = button(page, '打开项目目录')
  await open.press('Enter')
  await expect.poll(calls).toHaveLength(1)
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 900, height: 630 })
  await open.click()
  await expect.poll(calls).toHaveLength(2)
  await page.setViewportSize({ width: 1360, height: 820 })
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(page.getByLabel('访问令牌', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  for (const args of [{ projectId: 'other' }, { projectId, path: '/tmp' }]) {
    expect((await call(page, 'open_project_folder', args)).isError).toBe(true)
  }
  const dialog = page.getByRole('dialog', { name: '打开项目目录' })
  const cancel = call(page, 'open_project_folder', { projectId })
  await expect(dialog).toContainText('外部 MCP 客户端')
  await page.keyboard.press('Escape')
  expect((await cancel).structuredContent).toEqual({ status: 'cancelled' })
  expect(await calls()).toHaveLength(2)
  const approved = call(page, 'open_project_folder', { projectId })
  await dialog.getByRole('button', { name: '打开目录' }).press('Enter')
  const result = (await approved).structuredContent
  expect(result).toMatchObject({ status: 'opened', directories: ['Papers', 'Notes'] })
  expect(result).not.toHaveProperty('path')
  expect(await calls()).toEqual([projectId, projectId, projectId])
})

test('MCP 多光标请求须确认，写回真实进度，允许接管、回放、取消并拒绝越权', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const args = {
    projectId,
    cursors: 3,
    speed: 1,
    title: '研究路线',
    nodes: ['数据', '训练', '评估', '输出'],
    edges: [
      { from: 1, to: 2 },
      { from: 2, to: 3 },
      { from: 3, to: 4 },
    ],
  }
  expect((await call(page, 'create_diagram', { ...args, projectId: 'outside' })).isError).toBe(true)
  expect((await call(page, 'create_diagram', { ...args, cursors: 9 })).isError).toBe(true)
  const denied = call(page, 'create_diagram', args)
  await page.getByRole('dialog', { name: '新建示意图' }).getByRole('button', { name: '取消' }).click()
  expect((await denied).structuredContent).toEqual({ status: 'cancelled' })
  const next = call(page, 'create_diagram', args)
  const confirm = page.getByRole('button', { name: '确认执行' })
  await expect(page.getByLabel('绘图光标')).toHaveValue('3')
  await confirm.click()
  await button(page, '暂停绘制').click()
  await button(page, '绘制下一步').click()
  await button(page, '接管画布').click()
  await button(page, '结束绘制').click()
  const response = (await next).structuredContent
  expect(response).toMatchObject({
    status: 'saved',
    nodeCount: 3,
    edgeCount: 0,
    drawing: { outcome: 'taken_over', completed: 3, cursors: 3, total: 7 },
  })
  const plotId = response?.plotId
  expect(plotId).toBeTruthy()
  const edit = call(page, 'edit_diagram', {
    projectId,
    plotId,
    cursors: 2,
    changes: [
      { node: 1, label: '篡改' },
      { node: 2, label: '新值' },
    ],
  })
  await confirm.click()
  await button(page, '取消绘制').click()
  expect((await edit).structuredContent).toEqual({ status: 'cancelled' })
  await expect(button(page, '模块 · 数据')).toBeVisible()
  const replay = call(page, 'replay_diagram', { projectId, plotId, cursors: 2 })
  await button(page, '开始回放').click()
  await expect(page.locator('[data-cursor]')).toHaveCount(2)
  await button(page, '立即完成').click()
  expect((await replay).structuredContent).toMatchObject({
    status: 'completed',
    drawing: { total: 3, cursors: 2 },
  })
  const done = call(page, 'edit_diagram', {
    projectId,
    plotId,
    cursors: 1,
    changes: [{ node: 1, label: '输入' }],
  })
  await confirm.click()
  expect((await done).structuredContent).toMatchObject({
    status: 'saved',
    plotId,
    drawing: { completed: 1, outcome: 'completed' },
  })
  await expect(button(page, '模块 · 输入')).toBeVisible()
  await button(page, '撤销绘图更改').click()
  await expect(button(page, '模块 · 数据')).toBeVisible()
})

test('MCP 原图重绘限制项目、路径与文件选择，取消或确认后回传实际结果', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const name = 'trace_diagram'
  const args = { projectId, title: '参考图', cursors: 2 }
  expect((await call(page, name, { ...args, projectId: 'outside' })).isError).toBe(true)
  expect((await call(page, name, { ...args, path: 'private.png' })).isError).toBe(true)
  const dialog = page.getByRole('dialog', { name: '描摹轮廓' })
  const denied = call(page, name, args)
  await expect(button(page, '开始重绘')).toBeDisabled()
  await dialog.getByRole('button', { name: '取消' }).click()
  expect((await denied).structuredContent?.status).toBe('cancelled')
  const file = await diagramReference(page)
  for (const cancel of [true, false]) {
    const running = call(page, name, args)
    await dialog.getByLabel('选择本机文件').setInputFiles(file)
    await button(page, '开始重绘').click()
    await button(page, cancel ? '取消绘制' : '立即完成').click()
    const output = (await running).structuredContent
    if (cancel) expect(output?.status).toBe('cancelled')
    else {
      expect(output).toMatchObject({ status: 'saved', drawing: { outcome: 'completed', cursors: 2 } })
      expect(output?.plotId).toBeTruthy()
      expect(Number(output?.nodeCount)).toBeGreaterThan(2)
      expect(JSON.stringify(output)).not.toMatch(/reference\.png|base64|contours/)
    }
  }
})

test('MCP 单光标导图限制共享范围和续绘，取消修改保留编辑记录，完成后可编辑', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const find = await call(page, 'find_actions', { module: '导图', query: '单光标' })
  expect(JSON.stringify(find)).toContain('vell_stream_mindmap')
  expect(JSON.stringify(find)).not.toContain('vell_replay_mindmap')
  const name = 'stream_mindmap'
  const args = {
    projectId,
    part: 1,
    last: false,
    title: '文献梳理',
    nodes: [
      { topic: '方法', parent: 0 },
      { topic: '实验', parent: 0 },
    ],
  }
  expect((await call(page, name, { ...args, projectId: 'outside' })).isError).toBe(true)
  expect((await call(page, name, { ...args, cursors: 2 })).isError).toBe(true)
  const rejected = call(page, name, args)
  await page.getByRole('dialog', { name: '实时绘制思维导图' }).getByRole('button', { name: '取消' }).click()
  expect((await rejected).structuredContent?.status).toBe('cancelled')
  const start = call(page, name, args)
  await button(page, '开始绘制').click()
  const progress = (await start).structuredContent
  expect(progress).toMatchObject({
    status: 'drawing',
    nodeCount: 3,
    cursors: 1,
    nextPart: 2,
    stream: expect.any(String),
  })
  const live = page.locator('.mm-live')
  await expect(live.locator('[data-cursor]')).toHaveCount(1)
  await button(page, '暂停绘制').press('Enter')
  const last = {
    projectId,
    stream: progress?.stream,
    part: 2,
    last: true,
    nodes: [{ topic: '对照实验', parent: 2 }],
  }
  expect((await call(page, name, { ...last, stream: 'other' })).isError).toBe(true)
  expect((await call(page, name, { ...last, part: 3 })).isError).toBe(true)
  expect((await call(page, name, { ...last, nodes: [{ topic: '错误', parent: 3 }] })).isError).toBe(true)
  const end = call(page, name, last)
  await expect(live).toContainText('已暂停')
  await button(page, '立即完成').click()
  const result = (await end).structuredContent
  expect(result).toMatchObject({ status: 'saved', nodes: 4, cursors: 1, mindMapId: expect.any(String) })
  await expect(page.locator('.me-tpc')).toHaveCount(4)
  await page.locator('.me-tpc').filter({ hasText: '方法' }).dblclick()
  const input = page.getByRole('textbox', { name: '节点文字' })
  await input.fill('研究方法')
  await input.press('Enter')
  await expect(button(page, '撤销')).toBeEnabled()
  const edit = () =>
    call(page, 'edit_mindmap', {
      projectId,
      mindMapId: result?.mindMapId,
      speed: 1,
      changes: [
        { node: 2, topic: '编码方法' },
        { parent: 2, topic: '注意力机制' },
      ],
    })
  const cancel = edit()
  const approval = page.getByRole('dialog', { name: '修改思维导图' })
  await expect(approval).toContainText('研究方法 → 编码方法')
  await expect(approval).toContainText('编码方法 → 注意力机制')
  await button(page, '开始绘制').click()
  await expect(live.locator('[data-cursor]')).toHaveCount(1)
  await expect(live).toContainText('0 / 2')
  await live.press('Escape')
  expect((await cancel).structuredContent?.status).toBe('cancelled')
  await expect(page.locator('.me-tpc').filter({ hasText: '研究方法' })).toBeVisible()
  await expect(page.locator('.me-tpc')).toHaveCount(4)
  await button(page, '撤销').click()
  await expect(page.locator('.me-tpc').filter({ hasText: '研究方法' })).toHaveCount(0)
  await button(page, '重做').click()
  const editing = edit()
  await button(page, '开始绘制').click()
  await expect(live.locator('[data-cursor]')).toHaveCount(1)
  await button(page, '立即完成').click()
  expect((await editing).structuredContent).toMatchObject({
    status: 'saved',
    nodes: 5,
    mindMapId: result?.mindMapId,
    cursors: 1,
  })
  await expect(page.locator('.me-tpc').filter({ hasText: '编码方法' })).toBeVisible()
  await expect(page.locator('.me-tpc').filter({ hasText: '注意力机制' })).toBeVisible()
  await expect(page.getByRole('button', { name: /回放/ })).toHaveCount(0)
  await button(page, '撤销').click()
  await expect(page.locator('.me-tpc').filter({ hasText: '研究方法' })).toBeVisible()
  await expect(page.locator('.me-tpc')).toHaveCount(4)
  await button(page, '撤销').click()
  await expect(page.locator('.me-tpc').filter({ hasText: '研究方法' })).toHaveCount(0)
  await button(page, '重做').click()
  await button(page, '重做').click()
  await expect(page.locator('.me-tpc').filter({ hasText: '编码方法' })).toBeVisible()
  await expect(page.locator('.me-tpc')).toHaveCount(5)
})

test('MCP 分批实时绘图限制共享项目和续绘权限，取消不落盘，只在末批回传已保存', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const start = {
    projectId,
    title: '模型图',
    width: 1000,
    height: 600,
    part: 1,
    last: false,
    drawing: 'G region 50 30 400 180 8 123456 ffffff\nN input 220 70 160 60 8 123456 ffffff 22 123456 b 起点',
  }
  const name = 'stream_diagram'
  expect((await call(page, name, { ...start, projectId: 'outside' })).isError).toBe(true)
  const rejected = call(page, name, start)
  await page.getByRole('dialog', { name: '实时绘图' }).getByRole('button', { name: '取消' }).click()
  expect((await rejected).structuredContent?.status).toBe('cancelled')
  const first = call(page, name, start)
  await button(page, '开始绘制').click()
  const progress = (await first).structuredContent
  expect(progress).toMatchObject({ status: 'drawing', nodeCount: 2, nextPart: 2 })
  await expect(page.locator('.drawing-live')).toContainText('起点')
  const last = {
    projectId,
    stream: progress?.stream,
    part: 2,
    last: true,
    drawing: 'T @end 700 100 22 123456 b 终点\nE input.R end.L 223344 2',
  }
  expect((await call(page, name, { ...last, stream: 'outside' })).isError).toBe(true)
  expect((await call(page, name, { ...last, part: 3 })).isError).toBe(true)
  expect((await call(page, name, { ...last, drawing: 'bad' })).isError).toBe(true)
  expect((await call(page, name, { ...last, drawing: start.drawing })).isError).toBe(true)
  // The label is already visible while its cursor is still drawing. Take over only after both nodes are committed.
  await expect(page.locator('.drawing-live .drawing-activity')).toContainText('等待下一批图元')
  await button(page, '接管画布').click()
  const waiting = call(page, name, last)
  await expect(button(page, '模块 · 起点')).toBeVisible()
  await button(page, '让 AI 继续').click()
  const result = (await waiting).structuredContent
  expect(result).toMatchObject({
    status: 'saved',
    nodeCount: 3,
    sections: 1,
    textCount: 2,
    connectedEdges: 1,
    drawing: { completed: 4, total: 4 },
  })
  await expect(button(page, '文字 · 终点')).toBeVisible()
})
