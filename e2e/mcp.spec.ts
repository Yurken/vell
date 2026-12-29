import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { button, send } from './assistantFixture'
import { setupShortcut } from './shortcutHost'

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
          const req = args.request as { mcpEnabled?: boolean }
          const emit = (event: object) => (args.onEvent as Channel).onmessage({ ...req, ...event })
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
  await expect(page.getByLabel('笔记内容')).toHaveValue('带页码的笔记')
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
  await button(page, '模型设置').click()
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
