import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { localSearchModel, localSearchRequests } from './localSearchModel'
import { expectNote, fillNote } from './noteEditor'
import { button, send } from './assistantFixture'
import { setupShortcut } from './shortcutHost'
import { metadataPaper, doi } from './metadataPaper'
import { textPaper } from './textPaper'
import { linkedBib, linkedChapter, linkedMain, selectedCitation } from './texPaperLinks'
import { texHost } from './texHost'
import { diagramReference } from './diagramReference'
import { emptyWorkspace } from '../src/shared/model'

async function setup(page: Page, reloadWorkspace = false) {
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
            downloadUrl: 'https://github.com/Yurken/vell/releases/download/v1.1.0/Vell-v1.1.0-macOS-arm64.dmg' }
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
  await setupShortcut(page, { reloadWorkspace })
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
for (const mode of ['hybrid', 'auto']) {
  test('MCP 本机混合检索遵守只读共享，拒绝越权，取消后不取向量，确认后可回查原记录 · ' + mode, async ({ page }) => {
    await setup(page)
    await page.locator('.start-list').getByText('新建笔记').click()
    const reason = 'Mini-batch size was reduced to 16 to fit GPU memory.'
    await fillNote(page, reason)
    await preferences(page)
    const projectId = await page.getByLabel('共享范围').inputValue()
    await expect(page.getByLabel('访问权限')).toHaveValue('read')
    await button(page, '开启共享').click()
    await expect(button(page, '停止共享')).toBeVisible()
    await page.keyboard.press('Escape')
    const args = { projectId, mode, kind: 'note', query: '批量大小为何调小？' }
    expect((await call(page, 'search', args)).structuredContent?.status).toBe(mode === 'auto' ? 'fallback' : 'unavailable')
    await localSearchModel(page)
    for (const extra of [{ projectId: 'other' }, { model: 'other' }, { port: 1 }, { kind: 'code' }])
      expect((await call(page, 'search', { ...args, ...extra })).isError).toBe(true)
    const review = page.getByRole('dialog', { name: '本机混合检索' })
    const first = call(page, 'search', args)
    await expect(review).toContainText('外部 MCP 客户端')
    await expect(review).toContainText('笔记 · 1 段')
    await expect(review).not.toContainText(reason)
    await review.getByRole('button', { name: '取消' }).click()
    expect((await first).structuredContent).toEqual({ status: 'cancelled' })
    expect(await localSearchRequests(page)).toEqual([])
    const second = call(page, 'search', args)
    await review.getByRole('button', { name: '允许本次检索' }).click()
    const result = await second
    expect(result.structuredContent).toMatchObject({
      status: 'completed',
      items: [{ projectId, match: '语义', snippet: reason }],
    })
    const [hit] = result.structuredContent!.items as { noteId: string }[]
    const checked = await call(page, 'get_record', { projectId, collection: 'notes', id: hit.noteId })
    expect(checked.structuredContent).toMatchObject({ record: { text: reason } })
    expect((await localSearchRequests(page)).map((r) => r.input)).toEqual([[args.query], [reason]])
    const again = call(page, 'search', args)
    await review.getByRole('button', { name: '允许本次检索' }).click()
    expect((await again).structuredContent?.status).toBe('completed')
    expect((await localSearchRequests(page)).map((r) => r.input)).toEqual([
      [args.query],
      [reason],
      [args.query],
    ])
  })
}

test('MCP 混合检索只处理匹配的编号，不存在的编号无需请求本机服务', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  const text = 'R28 实测为 0.347。'
  const note = await call(page, 'save_note', { projectId, text })
  await call(page, 'save_note', { projectId, text: 'R280 的 MRR 为 0.999。' })
  await call(page, 'save_note', { projectId, text: 'R28-1 的 MRR 为 0.840。' })
  await page.keyboard.press('Escape')
  await localSearchModel(page)
  const review = page.getByRole('dialog', { name: '本机混合检索' })
  const find = (query: string) => call(page, 'search', { projectId, mode: 'hybrid', kind: 'note', query })
  const query = 'Ｒ２８ 的 MRR'
  const cancelled = find(query)
  await review.getByRole('button', { name: '取消' }).click()
  expect((await cancelled).structuredContent).toEqual({ status: 'cancelled' })
  expect(await localSearchRequests(page)).toEqual([])
  const pending = find(query)
  await review.getByRole('button', { name: '允许本次检索' }).press('Enter')
  expect((await pending).structuredContent).toMatchObject({
    status: 'completed',
    unmatchedIdentifiers: [],
    items: [{ snippet: text, noteId: note.structuredContent!.noteId, identifierMatches: { snippet: ['R28'], title: [] } }],
  })
  const missing = find('R27')
  await review.getByRole('button', { name: '允许本次检索' }).click()
  expect((await missing).structuredContent).toMatchObject({
    status: 'fallback',
    unmatchedIdentifiers: ['R27'],
    items: [],
  })
  expect((await localSearchRequests(page)).flatMap((r) => r.input)).toEqual([query, text])
})

test('MCP 核对完整数值与实验行号，拒绝越权，取消后不向本机模型提交候选', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  const text = 'R28 TKG-42_A MRR=0.34\nR29 TKG-42_B MRR=0.347'
  const note = await call(page, 'save_note', { projectId, text })
  await call(page, 'save_note', { projectId, text: '相对变化 −0.34，误差为 0.34%。' })
  await page.keyboard.press('Escape')
  await localSearchModel(page)
  const search = (query: string, mode = 'keywords') => call(page, 'search', { query, mode, projectId })
  expect((await search('0.34', 'exact')).structuredContent).toMatchObject({ candidateOnly: true, total: 2 })
  expect((await search('R28 TKG-42_B')).structuredContent).toMatchObject({ candidateOnly: true, items: [] })
  const expected = { candidateOnly: true, items: [{ noteId: note.structuredContent!.noteId, snippet: text }] }
  expect((await search('0.34')).structuredContent).toMatchObject(expected)
  const wrong = { query: '0.34', mode: 'hybrid', projectId: 'not-shared' }
  expect((await call(page, 'search', wrong)).isError).toBe(true)
  const review = page.getByRole('dialog', { name: '本机混合检索' })
  const cancel = search('0.34', 'hybrid')
  await review.getByRole('button', { name: '取消' }).click()
  expect((await cancel).structuredContent).toEqual({ status: 'cancelled' })
  expect(await localSearchRequests(page)).toEqual([])
  const allow = search('0.34', 'hybrid')
  await review.getByRole('button', { name: '允许本次检索' }).click()
  expect((await allow).structuredContent).toMatchObject(expected)
  expect((await localSearchRequests(page)).flatMap((r) => r.input)).toEqual(['0.34', text])
  const checked = await call(page, 'get_record', { projectId, collection: 'notes', id: note.structuredContent!.noteId })
  expect(checked.structuredContent).toMatchObject({ record: { text } })
})

test('MCP 关键词检索逐页标明标题命中和缺失编号，通用关键词不能算作实测依据', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  const measured = '实测 MRR 为 0.347。'
  const text = '# R28\n' + '常规检查。'.repeat(220) + measured
  const note = await call(page, 'save_note', { projectId, text })
  const style = 'MRR 保留三位小数。'
  await call(page, 'save_note', { projectId, text: style })
  await call(page, 'save_note', { projectId, text: 'R270 实测 MRR 为 0.999。' })
  const args = { projectId, mode: 'keywords', query: '对比 R28 和 R27 的实测 MRR', limit: 1 }
  expect((await call(page, 'search', { ...args, projectId: 'other' })).isError).toBe(true)
  const first = (await call(page, 'search', args)).structuredContent!
  expect(first).toMatchObject({
    candidateOnly: true,
    unmatchedIdentifiers: ['R27'],
    nextOffset: 1,
    items: [{
      noteId: note.structuredContent!.noteId,
      snippet: expect.stringContaining(measured),
      identifierMatches: { snippet: [], title: ['R28'] },
    }],
  })
  const [hit] = first.items as { noteId: string }[]
  const checked = await call(page, 'get_record', { projectId, collection: 'notes', id: hit.noteId })
  expect(checked.structuredContent).toMatchObject({ record: { text } })
  const next = (await call(page, 'search', { ...args, offset: first.nextOffset })).structuredContent!
  expect(next).toMatchObject({
    unmatchedIdentifiers: ['R28', 'R27'],
    nextOffset: null,
    items: [{ snippet: style, identifierMatches: { snippet: [], title: [] } }],
  })
  expect(JSON.stringify([first, next])).not.toMatch(/0\.999|R270|identifierTitle/)
  expect((await call(page, 'search', { projectId, query: 'R27' })).structuredContent).toMatchObject({
    candidateOnly: true,
    message: expect.stringContaining('更长的编号'),
    total: 1,
  })
})

test('MCP 关键词检索返回可核对的笔记，默认保留精确查找并拒绝其他项目', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  const text = '去掉突发特征后，长预测窗口的误差增大。'
  const note = await call(page, 'save_note', { projectId, text })
  const args = { projectId, query: '突发特征 误差' }
  const search = { ...args, mode: 'keywords' }
  const list = await call(page, 'find_actions', { query: 'BM25' })
  expect(list.structuredContent).toMatchObject({ actions: [{ name: 'vell_search' }] })
  expect((await call(page, 'search', args)).structuredContent?.total).toBe(0)
  expect((await call(page, 'search', { ...search, projectId: 'another' })).isError).toBe(true)
  const found = (await call(page, 'search', search)).structuredContent!
  expect(found).not.toHaveProperty('unmatchedIdentifiers')
  expect(found).toMatchObject({
    mode: 'keywords',
    items: [{ projectId, noteId: note.structuredContent!.noteId, snippet: text }],
  })
  const [hit] = found.items as { noteId: string }[]
  const checked = await call(page, 'get_record', { projectId, collection: 'notes', id: hit.noteId })
  expect(checked.structuredContent).toMatchObject({ record: { text } })
  await button(page, '停止共享').click()
  await expect(button(page, '开启共享')).toBeVisible()
})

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

test('MCP 临时查阅 LaTeX 按项目和单个文件授权，取消后不返回内容', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(JSON.stringify(await call(page, 'find_actions', { query: '临时 .tex' }))).toContain(
    'vell_read_temporary',
  )
  const temporary = (args = {}) => call(page, 'read_temporary', { projectId, ...args })
  expect((await temporary({ projectId: 'outside' })).isError).toBe(true)
  expect((await temporary({ path: 'other.tex' })).isError).toBe(true)
  const dialog = page.getByRole('dialog', { name: '临时阅读文件' })
  const cancelled = temporary()
  await expect(dialog).toContainText('外部 MCP 客户端')
  await page.keyboard.press('Escape')
  expect((await cancelled).structuredContent).toEqual({ status: 'cancelled' })
  const result = temporary()
  const confirm = dialog.getByRole('button', { name: '允许读取并发送' })
  await expect(confirm).toBeDisabled()
  const text = '\\section{核对公式}\n\\input{appendix}\n密码：无需记录'
  await dialog.getByLabel('选择本机文件').setInputFiles({
    name: 'private-title.tex',
    mimeType: 'application/x-tex',
    buffer: Buffer.from(text),
  })
  await confirm.click()
  const content = (await result).structuredContent
  expect(content?.text).toContain('\\section{核对公式}\n\\input{appendix}')
  expect(JSON.stringify(content)).not.toMatch(/private-title|无需记录/)
})

test('MCP 用原文编号反查 BibTeX 位置，拒绝跨项目、错误序号和错误文献，取消不跳转', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const found = await call(page, 'find_actions', { module: '阅读', query: '引用位置' })
  for (const name of ['vell_export_draft', 'vell_open']) expect(JSON.stringify(found)).toContain(name)
  const pdf = metadataPaper('article.pdf', 'ref')
  const paperId = (
    await call(page, 'import_pdf', { projectId, fileName: pdf.name, base64: pdf.buffer.toString('base64') })
  ).structuredContent?.paperId
  expect((await call(page, 'save_reference', { projectId, paperId, doi })).structuredContent?.paperId).toBe(
    paperId,
  )
  const draftId = (await call(page, 'save_draft', { projectId, tex: linkedMain })).structuredContent?.draftId
  const file = { projectId, draftId, fileName: 'eval.tex' }
  await call(page, 'save_draft_file', { ...file, text: linkedChapter })
  await call(page, 'save_draft_file', { ...file, fileName: 'refs.bib', text: linkedBib })
  const bib = await call(page, 'export_draft', { projectId, draftId, format: 'bibliography' })
  expect(bib.structuredContent?.record).toMatchObject({
    entries: [{ paperId, matchedBy: 'doi', key: 'trial' }],
  })
  const read = { projectId, format: 'citation_uses', paperId }
  for (const invalid of [
    { projectId: 'elsewhere' },
    { paperId: 'wrong' },
    { draftId: 'outside' },
    { fileName: '../x' },
  ])
    expect((await call(page, 'export_draft', { ...read, ...invalid })).isError).toBe(true)
  const result = await call(page, 'export_draft', read)
  const record = result.structuredContent?.record as {
    uses: { draftId: string; fileName: string; citationKey: string; occurrence: number }[]
  }
  expect(record.uses).toMatchObject([
    { draftId, occurrence: 1 },
    { draftId, occurrence: 2, excerpt: '重复实验\\citep[附录]{trial}。' },
  ])
  await call(page, 'open', { projectId, view: 'pdf', paperId })
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  const { fileName, citationKey, occurrence } = record.uses[1]
  const target = { projectId, view: 'write', id: draftId, paperId, fileName, citationKey, occurrence }
  for (const invalid of [
    { projectId: 'other' },
    { paperId: 'wrong' },
    { occurrence: 0 },
    { occurrence: 3 },
    { fileName: 'refs.bib' },
    { citationKey: 'bad' },
  ])
    expect((await call(page, 'open', { ...target, ...invalid })).isError).toBe(true)
  const dialog = page.getByRole('dialog', { name: '打开文稿文件' })
  const cancel = call(page, 'open', target)
  await expect(dialog).toContainText('trial')
  await page.keyboard.press('Escape')
  expect((await cancel).structuredContent?.status).toBe('cancelled')
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  for (const n of [2, 1, 2]) {
    const active = call(page, 'open', { ...target, occurrence: n })
    await dialog.getByRole('button', { name: '打开', exact: true }).click()
    expect((await active).structuredContent).toMatchObject({
      status: 'opened',
      citationKey,
      occurrence: n,
      fileName,
    })
    await selectedCitation(page, n === 1 ? '\\cite{trial}' : '\\citep[附录]{trial}')
  }
  expect((await call(page, 'export_draft', file)).structuredContent?.record).toBe(linkedChapter)
  const original = button(page, '打开原文 trial')
  await expect(original).toBeVisible()
  await call(page, 'save_reference', { projectId, paperId, doi: '10.1234/replaced' })
  await expect(original).toHaveCount(0)
  expect((await call(page, 'open', target)).isError).toBe(true)
  expect((await call(page, 'export_draft', read)).structuredContent?.record).toEqual({ uses: [] })
  await call(page, 'save_reference', { projectId, paperId, doi })
  await expect(original).toBeVisible()
  await selectedCitation(page, '\\citep[附录]{trial}')
})

test('MCP 插入 LaTeX 引用只修改授权文稿，取消不落盘，确认后能核对引用位置', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const tools = await call(page, 'find_actions', { module: '写作', query: '插入引用' })
  expect(JSON.stringify(tools)).toContain('vell_insert_tex_citation')
  const tex =
    '\\documentclass{article}\n\\title{Analysis}\n\\begin{document}\n\\input{part}\n\\bibliography{refs}\n\\end{document}'
  const draftId = (await call(page, 'save_draft', { projectId, tex })).structuredContent?.draftId
  const draft = { projectId, draftId }
  const file = { ...draft, fileName: 'part.tex' }
  await call(page, 'save_draft_file', { ...file, text: '训练集结果。' })
  await call(page, 'save_draft_file', { ...draft, fileName: 'refs.bib', text: '@article{time,title={Time}}' })
  const args = { ...file, citationKey: 'time', afterText: '训练集结果' }
  for (const invalid of [{ projectId: 'other' }, { fileName: '../part.tex' }, { citationKey: 'missing' }])
    expect((await call(page, 'insert_tex_citation', { ...args, ...invalid })).isError).toBe(true)
  const approval = page.getByRole('dialog', { name: '插入 LaTeX 引用' })
  const cancelled = call(page, 'insert_tex_citation', args)
  await expect(approval).toContainText('训练集结果')
  await expect(approval).toContainText('part.tex')
  await expect(approval).toContainText('Analysis')
  await page.keyboard.press('Escape')
  expect((await cancelled).structuredContent?.status).toBe('cancelled')
  expect((await call(page, 'export_draft', file)).structuredContent?.record).toBe('训练集结果。')
  const done = call(page, 'insert_tex_citation', args)
  await approval.getByRole('button', { name: '插入引用' }).click()
  expect((await done).structuredContent).toMatchObject({
    status: 'saved',
    fileName: 'part.tex',
    citationKey: 'time',
  })
  expect((await call(page, 'export_draft', file)).structuredContent?.record).toBe('训练集结果\\cite{time}。')
  expect(
    (await call(page, 'export_draft', { ...draft, format: 'bibliography' })).structuredContent?.record,
  ).toMatchObject({
    entries: [{ key: 'time', uses: [{ file: 'part.tex', offset: 5 }] }],
  })
  expect((await call(page, 'export_draft', draft)).structuredContent?.record).toBe(tex)
  const target = { projectId, view: 'write', id: draftId, fileName: 'part.tex' }
  const available = await call(page, 'find_actions', { module: '写作', query: '打开文件' })
  expect(JSON.stringify(available)).toContain('vell_open')
  for (const invalid of [{ projectId: 'other' }, { view: 'notes' }, { fileName: '../part.tex' }])
    expect((await call(page, 'open', { ...target, ...invalid })).isError).toBe(true)
  const open = page.getByRole('dialog', { name: '打开文稿文件' })
  const cancelOpen = call(page, 'open', target)
  await expect(open).toContainText('part.tex')
  await page.keyboard.press('Escape')
  expect((await cancelOpen).structuredContent?.status).toBe('cancelled')
  await expect(page.getByLabel('part.tex 源码')).toHaveCount(0)
  const accepted = call(page, 'open', target)
  await open.getByRole('button', { name: '打开', exact: true }).click()
  expect((await accepted).structuredContent).toMatchObject({
    status: 'opened',
    view: 'write',
    fileName: 'part.tex',
  })
  await expect(page.getByLabel('part.tex 源码')).toHaveValue('训练集结果\\cite{time}。')
  await call(page, 'open', { projectId, view: 'notes' })
  expect(
    (await call(page, 'open', { projectId, view: 'write', id: draftId })).structuredContent,
  ).toMatchObject({ fileName: 'part.tex' })
  const chapter = page.getByLabel('part.tex 源码')
  await chapter.focus()
  await chapter.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 3, 'backward'))
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await call(page, 'open', { projectId, view: 'notes' })
  const text = '改过的内容。'
  const updated = await call(page, 'save_draft_file', {
    ...file,
    expectedText: '训练集结果\\cite{time}。',
    text,
  })
  expect(updated.structuredContent?.fileName).toBe('part.tex')
  await button(page, '后退').click()
  await expect(chapter).toHaveValue(text)
  expect(await chapter.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    0, 0,
  ])
  await call(page, 'open', { projectId, view: 'notes' })
  const removed = await call(page, 'save_draft_file', { ...file, expectedText: text, remove: true })
  expect(removed.structuredContent?.removed).toBe(true)
  await button(page, '后退').click()
  await expect(chapter).toHaveCount(0)
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toHaveValue(tex)
  await button(page, '按段落编辑').click()
  await expect(button(page, '编辑 LaTeX 源码')).toBeVisible()
  const main = call(page, 'open', { ...target, fileName: 'main.tex' })
  await open.getByRole('button', { name: '打开', exact: true }).click()
  expect((await main).structuredContent).toMatchObject({ status: 'opened', fileName: 'main.tex' })
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toHaveValue(tex)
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
test('MCP 只读共享下按轮查阅手动记忆，取消不返回编号，确认后可单独核对原记录', async ({ page }) => {
  const data = emptyWorkspace()
  const p = data.projects[0]
  p.assistantMemories = [
    { id: 'unread', text: '未读内容', updated: 1 },
    { id: 'read', text: '手动选择的划分约定', updated: 2 },
  ]
  p.messages.push({
    id: 'prior', sessionId: p.sessionId, question: '私有问题', answer: '私有回复', excludeFromHistory: true,
    materialLabels: ['项目记忆 · 1', '项目记忆 · 2'], coverage: { total: 2, order: [0, 1], pages: [1] },
    materialMemoryRefs: [{ index: 1, id: 'read', updated: 2 }],
  })
  await page.addInitScript((w) => sessionStorage.setItem('saved', JSON.stringify(w)), data)
  await setup(page, true)
  await preferences(page)
  await expect(page.getByLabel('访问权限')).toHaveValue('read')
  await page.getByLabel(/包含助手对话、项目记忆/).check()
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const args = { projectId: p.id }
  expect((await call(page, 'turn_memories', { projectId: 'outside' })).isError).toBe(true)
  const review = page.getByRole('dialog', { name: '查看本轮记忆记录' })
  const first = call(page, 'turn_memories', args)
  await expect(review).toContainText('第 1 轮')
  await expect(review).not.toContainText(/划分约定|未读内容|私有/)
  await review.getByRole('button', { name: '取消' }).click()
  const cancelled = await first
  expect(cancelled.structuredContent?.status).toBe('cancelled')
  expect(JSON.stringify(cancelled)).not.toMatch(/memoryId|划分约定|未读内容|私有/)
  const second = call(page, 'turn_memories', { ...args, turn: 1 })
  await review.getByRole('button', { name: '允许本次查阅' }).press('Enter')
  const response = await second
  expect(response.structuredContent).toEqual({
    turn: 1, total: 1, nextOffset: null, items: [{ kind: 'manual', status: 'current', memoryId: 'read' }],
  })
  const [item] = response.structuredContent!.items as { memoryId: string }[]
  const record = await call(page, 'get_record', { ...args, collection: 'memories', id: item.memoryId })
  expect(record.structuredContent).toMatchObject({ record: { text: '手动选择的划分约定' } })
})

test('MCP 复核记忆所引 PDF，原句和笔记同文仍可定位，取消后留在笔记', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await page.getByLabel(/包含助手对话、项目记忆/).check()
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const file = metadataPaper('article.pdf', 'v1')
  const upload = await call(page, 'import_pdf', {
    projectId, fileName: file.name, base64: file.buffer.toString('base64'),
  })
  const paperId = upload.structuredContent!.paperId
  const quote = 'Anchored evidence v1'
  const source = { paperId, page: 1, quote }
  const note = await call(page, 'save_note', { projectId, text: quote, source })
  const noteId = note.structuredContent!.noteId
  await call(page, 'open', { projectId, view: 'notes', id: noteId })
  await expectNote(page, quote)
  const save = { projectId, noteId, text: '证据取自论文', sourceQuote: 'Anchored evidence' }
  expect((await call(page, 'save_memory', save)).isError).toBe(true)
  const task = call(page, 'save_memory', { ...save, sourceField: 'pdf' })
  const confirm = page.getByRole('dialog', { name: '保存项目记忆' })
  await expect(confirm).toContainText('PDF 摘录')
  await confirm.getByRole('button', { name: '保存记忆' }).click()
  expect((await task).structuredContent).toMatchObject({ status: 'saved', noteId, paperId, page: 1 })
  const listed = (await call(page, 'list_memories', { projectId })).structuredContent!
  expect(JSON.stringify(listed)).not.toContain('Anchored')
  const [item] = listed.items as Record<string, unknown>[]
  const args = { projectId, view: 'pdf', noteId: item.noteId, page: item.page, paperId: item.paperId }
  for (const invalid of [{ page: 2 }, { noteId: 'absent' }, { projectId: 'other' }])
    expect((await call(page, 'open', { ...args, ...invalid })).isError).toBe(true)
  const open = page.getByRole('dialog', { name: '打开笔记原文' })
  const cancel = call(page, 'open', args)
  await expect(open).toContainText(quote)
  await open.getByRole('button', { name: '取消' }).click()
  expect((await cancel).structuredContent).toEqual({ status: 'cancelled' })
  await expectNote(page, quote)
  const next = call(page, 'open', args)
  await open.getByRole('button', { name: '打开', exact: true }).press('Enter')
  expect((await next).structuredContent).toMatchObject({ status: 'opened', paperId, noteId, page: 1 })
  const reader = page.getByLabel('PDF 阅读器')
  await expect(reader.locator('.rd-marks span').first()).toBeInViewport()
  await reader.getByRole('button', { name: '返回笔记' }).click()
  await expectNote(page, quote)
})

test('MCP 关联前提核对两页原文，取消不写入，确认后可导出带页码的 Markdown', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const premise = 'Let V be finite dimensional.'
  const claim = 'All norms on V are equivalent.'
  const file = textPaper('Theorem.pdf', [[premise], [claim]])
  const upload = await call(page, 'import_pdf', {
    projectId, fileName: file.name, base64: file.buffer.toString('base64'),
  })
  const paperId = upload.structuredContent!.paperId
  const note = await call(page, 'save_note', { projectId, text: '范数等价', source: { paperId, page: 2, quote: claim } })
  const noteId = note.structuredContent!.noteId
  const args = { projectId, noteId, action: 'add', source: { paperId, page: 1, quote: premise } }
  const markdown = async () => (await call(page, 'export_note', { projectId, noteId })).structuredContent!.text
  expect((await call(page, 'set_note_premise', { ...args, projectId: 'other' })).isError).toBe(true)
  const request = page.getByRole('dialog', { name: '管理笔记前提' })
  const cancelled = call(page, 'set_note_premise', args)
  await expect(request).toContainText(claim)
  await expect(request).toContainText(premise)
  await request.getByText('取消', { exact: true }).click()
  expect((await cancelled).structuredContent?.status).toBe('cancelled')
  expect(await markdown()).not.toContain(premise)
  const accepted = call(page, 'set_note_premise', args)
  await request.getByRole('button', { name: '关联前提' }).click()
  expect((await accepted).structuredContent).toMatchObject({ noteId, paperId, status: 'saved', page: 1 })
  expect(await markdown()).toMatch(/第 2 页[^]*All norms[^]*第 1 页[^]*finite dimensional/)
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

test('MCP 在文稿预览期间修订实验，旧值无法插入，重选后正文关联新结果', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const original = 'MRR=0.347'
  const revised = 'MRR=0.353'
  const trial = await call(page, 'save_run', { projectId, name: 'R28', status: '已记录', result: original })
  const runId = trial.structuredContent?.runId
  expect(runId).toBeTruthy()
  const paragraphs = async () => (await call(page, 'list_paragraphs', { projectId })).structuredContent
  const before = await paragraphs()
  expect(before).toMatchObject({ total: 1, items: [{ text: '' }] })
  await page.locator('#left').getByText('实验', { exact: true }).click()
  const choose = button(page, 'R28 · 用于文稿')
  await choose.click()
  const dialog = page.getByRole('dialog', { name: '用于文稿' })
  const text = dialog.getByLabel('段落预览')
  const submit = dialog.getByRole('button', { name: '插入段落', exact: true })
  await expect(text).toHaveValue(original)
  await expect(submit).toBeEnabled()
  const update = { projectId, runId, result: revised }
  expect((await call(page, 'save_run', { ...update, projectId: 'other' })).isError).toBe(true)
  await expect(submit).toBeEnabled()
  expect((await call(page, 'save_run', update)).structuredContent).toMatchObject({ runId })
  await expect(dialog.getByRole('alert')).toContainText('实验记录已变化')
  await expect(text).toHaveValue(original)
  await expect(submit).toBeDisabled()
  await test.info().attach('实验变更后的写作预览', { body: await dialog.screenshot(), contentType: 'image/png' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 700, height: 610 })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(submit).toBeDisabled()
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  const cancel = dialog.getByRole('button', { name: '取消' })
  await expect(cancel).toBeInViewport({ ratio: 1 })
  await expect(submit).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await test.info().attach('暗色窄窗预览', { body: await dialog.screenshot(), contentType: 'image/png' })
  await page.setViewportSize({ width: 600, height: 460 })
  await text.focus()
  await text.press('End')
  await expect(cancel).toBeInViewport({ ratio: 1 })
  await expect(submit).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await cancel.click()
  expect(await paragraphs()).toEqual(before)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await choose.click()
  await expect(text).toHaveValue(revised)
  await submit.press('Enter')
  await expect(dialog).toHaveCount(0)
  const manuscript = page.getByRole('article', { name: 'LaTeX 文稿' })
  await expect(manuscript.getByLabel('段落正文')).toHaveValue(revised)
  await expect(manuscript.getByRole('button', { name: '实验 · R28' })).toBeVisible()
  expect(await paragraphs()).toMatchObject({ total: 1, items: [{ text: revised, runId }] })
  await test.info().attach('重选后的实验引用', { body: await manuscript.screenshot(), contentType: 'image/png' })
})

test('MCP 多份出处需逐次确认，两个编号可回读，修订实验立即停用关联记忆', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await page.getByLabel(/包含助手对话、项目记忆/).check()
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const note = await call(page, 'save_note', { projectId, text: '# 实验方案\n批量减半以满足内存限制。' })
  const trial = await call(page, 'save_run', {
    projectId,
    name: 'R28',
    status: '已记录',
    result: 'MRR=0.347',
  })
  const noteId = note.structuredContent!.noteId
  const runId = trial.structuredContent!.runId
  const sources = [
    { noteId, sourceQuote: '批量减半' },
    { runId, sourceQuote: '0.347' },
  ]
  const args = { projectId, text: 'R28 减半后达到预期', recall: 'relevant', sources }
  const lookup = async (extra = {}) =>
    (await call(page, 'list_memories', { projectId, ...extra })).structuredContent!
  expect(JSON.stringify(await call(page, 'find_actions', { query: '多份出处' }))).toContain(
    'vell_save_memory',
  )
  expect(
    (await call(page, 'save_memory', { ...args, sources: [sources[0], { runId: 'other' }] })).isError,
  ).toBe(true)
  const review = page.getByRole('dialog', { name: '保存项目记忆' })
  const first = call(page, 'save_memory', args)
  await expect(review).toContainText('笔记 · 实验方案')
  await expect(review).toContainText('批量减半以满足内存限制。')
  await expect(review).toContainText('实验 · R28')
  await expect(review).toContainText('MRR=0.347')
  await page.keyboard.press('Escape')
  expect((await first).structuredContent?.status).toBe('cancelled')
  expect((await lookup()).total).toBe(0)
  const second = call(page, 'save_memory', args)
  await review.getByRole('button', { name: '保存记忆' }).press('Enter')
  const saved = (await second).structuredContent!
  expect(saved).toMatchObject({ status: 'saved', sources: [{ noteId }, { runId }] })
  expect((await lookup({ forQuestion: 'R29 减半' })).total).toBe(0)
  const matched = await lookup({ forQuestion: 'R28 减半' })
  expect(matched).toMatchObject({ items: [{ id: saved.memoryId, sources: [{ noteId }, { runId }] }] })
  for (const ref of saved.sources as { noteId?: string; runId?: string }[]) {
    const collection = ref.noteId ? 'notes' : 'runs'
    const record = await call(page, 'get_record', { projectId, collection, id: ref.noteId ?? ref.runId })
    expect(JSON.stringify(record.structuredContent)).toContain(ref.noteId ? '批量减半' : 'MRR=0.347')
  }
  expect(
    (await call(page, 'save_run', { projectId, runId, result: 'MRR=0.353' })).structuredContent,
  ).toMatchObject({ runId })
  expect((await lookup({ forQuestion: 'R28 减半' })).total).toBe(0)
  expect(await lookup({ reviewOnly: true })).toMatchObject({
    items: [
      {
        id: saved.memoryId,
        sourceStatus: 'changed',
        sources: [{ sourceStatus: 'current' }, { sourceStatus: 'changed' }],
      },
    ],
  })
})

test('MCP 记忆出处可撤销、审批和回查，笔记变化后必须重新核对', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await page.getByLabel(/包含助手对话、项目记忆/).check()
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const text = '# 实验分组\n仅使用前三年训练'
  const noteId = (await call(page, 'save_note', { projectId, text })).structuredContent!.noteId
  const args = { projectId, noteId, text: '前三年作为训练集', recall: 'always', sourceQuote: '仅使用前三年训练' }
  expect((await call(page, 'save_memory', { ...args, sourceQuote: '并不存在的原句' })).isError).toBe(true)
  const review = page.getByRole('dialog', { name: '保存项目记忆' })
  expect(JSON.stringify(await call(page, 'find_actions', { query: '记忆出处' }))).toContain('vell_save_memory')
  expect((await call(page, 'save_memory', { ...args, projectId: 'other' })).isError).toBe(true)
  const cancelled = call(page, 'save_memory', args)
  await expect(review).toContainText('外部 MCP 客户端')
  await expect(review).toContainText('仅使用前三年训练')
  await expect(review).toContainText('摘录原文')
  await page.keyboard.press('Escape')
  expect((await cancelled).structuredContent).toMatchObject({ status: 'cancelled' })
  const approve = async (input: object) => {
    const task = call(page, 'save_memory', input)
    await review.getByRole('button', { name: '保存记忆' }).press('Enter')
    return (await task).structuredContent!
  }
  const saved = await approve(args)
  expect(saved).toMatchObject({ status: 'saved', noteId, sourceStatus: 'current', sourceRange: { field: 'text', start: 7 } })
  const lookup = async (extra = {}) => (await call(page, 'list_memories', { projectId, ...extra })).structuredContent!
  const matched = await lookup({ forQuestion: '继续' })
  const id = (matched.items as {noteId: string}[])[0].noteId
  const record = await call(page, 'get_record', { projectId, collection: 'notes', id })
  expect(record.structuredContent).toMatchObject({ record: { text } })
  const change = await call(page, 'save_note', { projectId, noteId, text: '# 实验分组\n调整为前四年' })
  expect(change.structuredContent).toMatchObject({ noteId })
  expect(await lookup({ forQuestion: '继续' })).toMatchObject({ total: 0 })
  expect(await lookup({ reviewOnly: true })).toMatchObject({ items: [{ noteId, sourceStatus: 'changed' }] })
  expect((await call(page, 'list_memories', { projectId, reviewOnly: true, forQuestion: '继续' })).isError).toBe(true)
  expect((await call(page, 'save_memory', { ...args, memoryId: saved.memoryId, expectedUpdated: saved.updated })).isError).toBe(true)
  const checked = await approve({ ...args, memoryId: saved.memoryId, sourceQuote: '调整为前四年', text: '前四年作为训练集', expectedUpdated: saved.updated })
  expect(checked).toMatchObject({ status: 'saved', unchanged: false, sourceStatus: 'current' })
  expect(await lookup({ reviewOnly: true })).toMatchObject({ total: 0 })
  expect(await lookup({forQuestion: '继续'})).toMatchObject({ items: [{ text: '前四年作为训练集' }] })
  const moved = '# 实验分组\n📚 补充说明\n调整为前四年'
  const start = moved.indexOf('调整')
  await call(page, 'save_note', { projectId, noteId, text: moved })
  expect((await call(page, 'list_memories', { projectId: 'other', reviewOnly: true })).isError).toBe(true)
  const pending = await lookup({ reviewOnly: true })
  const reviewRange = { field: 'text', start, end: moved.length }
  expect(pending.items).toMatchObject([{ noteId, sourceStatus: 'changed', reviewRange }])
  expect(JSON.stringify(pending)).not.toMatch(/quoteKey|调整为前四年|补充说明|sourceRange/)
  expect(JSON.stringify(await lookup())).not.toContain('reviewRange')
  const current = await call(page, 'get_record', { projectId, collection: 'notes', id })
  const updated = (current.structuredContent!.record as { text: string }).text
  const update = { ...args, memoryId: saved.memoryId, text: '前四年作为训练集',
    expectedUpdated: checked.updated, sourceQuote: updated.slice(reviewRange.start, reviewRange.end) }
  const decline = call(page, 'save_memory', update)
  await expect(review).toContainText('调整为前四年')
  await expect(review).toContainText('📚 补充说明')
  await page.keyboard.press('Escape')
  expect((await decline).structuredContent).toMatchObject({ status: 'cancelled' })
  expect(await lookup({ forQuestion: '继续' })).toMatchObject({ total: 0 })
  expect(await approve(update)).toMatchObject({ status: 'saved', sourceStatus: 'current', sourceRange: reviewRange })
  expect(await lookup({ reviewOnly: true })).toMatchObject({ total: 0 })
})

test('MCP 触发短语经确认生效，按问题查阅不返回备用短语，取消清除仍受限制', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await page.getByLabel(/包含助手对话、项目记忆/).check()
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const text = '复现时用 17、31、43 三组种子'
  const triggers = ['复现实验', 'seed list']
  const found = await call(page, 'find_actions', { query: '触发短语' })
  expect(JSON.stringify(found)).toContain('vell_save_memory')
  const input = { projectId, text, recall: 'relevant', triggers }
  expect((await call(page, 'save_memory', { ...input, projectId: 'other' })).isError).toBe(true)
  const pending = call(page, 'save_memory', input)
  const save = page.getByRole('dialog', { name: '保存项目记忆' })
  await expect(save).toContainText('触发短语')
  await expect(save).toContainText('seed list')
  await save.getByRole('button', { name: '保存记忆' }).click()
  const result = (await pending).structuredContent
  expect(result).toMatchObject({ status: 'saved', triggers })
  const target = { projectId, text, memoryId: result?.memoryId, expectedUpdated: result?.updated }
  const query = async (forQuestion: string) =>
    (await call(page, 'list_memories', { projectId, forQuestion })).structuredContent
  const match = await query('复现实验')
  expect(match).toMatchObject({ total: 1, items: [{ text }] })
  expect(JSON.stringify(match)).not.toMatch(/seed list|triggers/)
  const cancel = call(page, 'save_memory', { ...target, triggers: [] })
  await expect(save).toContainText('原触发短语')
  await expect(save).toContainText('恢复按正文匹配')
  await page.keyboard.press('Escape')
  expect((await cancel).structuredContent?.status).toBe('cancelled')
  expect(await query('种子')).toMatchObject({ total: 0 })
  const clear = call(page, 'save_memory', { ...target, triggers: [] })
  await save.getByRole('button', { name: '保存记忆' }).press('Enter')
  expect((await clear).structuredContent?.status).toBe('saved')
  expect(await query('种子')).toMatchObject({ total: 1 })
})

test('MCP 查阅记忆数值分歧，暂停一条后可用另一条，取消更正保留分歧', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await page.getByLabel(/包含助手对话、项目记忆/).check()
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const found = await call(page, 'find_actions', { query: '数值分歧' })
  expect(JSON.stringify(found)).toContain('vell_list_memories')
  const list = async (args: object = {}) =>
    (await call(page, 'list_memories', { projectId, ...args })).structuredContent
  const review = { reviewOnly: true }
  const question = { forQuestion: 'R28 的 MRR 是多少？' }
  const dialog = page.getByRole('dialog', { name: '保存项目记忆' })
  const save = async (text: string, target: object = {}, cancel = false) => {
    const pending = call(page, 'save_memory', { projectId, recall: 'relevant', text, ...target })
    await expect(dialog).toContainText(text)
    if (cancel) await page.keyboard.press('Escape')
    else await dialog.getByRole('button', { name: '保存记忆' }).click()
    const result = (await pending).structuredContent
    expect(result?.status).toBe(cancel ? 'cancelled' : 'saved')
    return result
  }
  const first = await save('R28 实测 MRR 为 0.347。')
  const second = await save('R28 MRR=0.821')
  const flagged = {
    total: 2,
    items: expect.arrayContaining(
      [first, second].map((item) =>
        expect.objectContaining({ id: item?.memoryId, paused: false, conflictingMetrics: ['MRR'] }),
      ),
    ),
  }
  expect(await list()).toMatchObject(flagged)
  expect(await list(review)).toMatchObject(flagged)
  expect(await list(question)).toMatchObject({ total: 0 })
  const target = { memoryId: second?.memoryId, expectedUpdated: second?.updated }
  for (const paused of [true, false]) {
    const pending = call(page, 'set_memory_pause', { projectId, ...target, paused })
    const pause = page.getByRole('dialog', { name: '调整本会话记忆' })
    await expect(pause).toContainText('R28 MRR=0.821')
    await pause.getByRole('button', { name: paused ? '暂停自动使用' : '恢复自动使用' }).click()
    expect((await pending).structuredContent).toMatchObject({ status: 'saved', paused })
    expect(await list(review)).toMatchObject(paused ? { total: 0 } : flagged)
    expect(await list(question)).toMatchObject(
      paused ? { total: 1, items: [{ id: first?.memoryId }] } : { total: 0 },
    )
  }
  await save('R28 MRR=0.347', target, true)
  expect(await list(review)).toMatchObject(flagged)
  expect(await list(question)).toMatchObject({ total: 0 })
  await save('R28 MRR=0.347', target)
  expect(await list(review)).toMatchObject({ total: 0 })
  expect(await list(question)).toMatchObject({ total: 2 })
})

test('MCP 长期记忆限定项目，确认后落盘，取消删除后可重新读取和删除', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await page.getByLabel(/包含助手对话、项目记忆/).check()
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const args = { projectId, text: '优先列出核心假设', recall: 'always', scope: 'write' }
  const discovery = await call(page, 'find_actions', { query: '记忆 适用范围' })
  expect(JSON.stringify(discovery)).toContain('vell_save_memory')
  expect((await call(page, 'save_memory', { ...args, scope: 'unknown' })).isError).toBe(true)
  expect((await call(page, 'save_memory', { ...args, projectId: 'other' })).isError).toBe(true)
  const task = call(page, 'save_memory', args)
  const save = page.getByRole('dialog', { name: '保存项目记忆' })
  await expect(save).toContainText('始终使用')
  await expect(save).toContainText('写作')
  await expect(save).toContainText('外部 MCP 客户端')
  await save.getByRole('button', { name: '保存记忆' }).click()
  const saved = (await task).structuredContent
  expect(saved).toMatchObject({ status: 'saved', recall: 'always', scope: 'write' })
  const target = { projectId, memoryId: saved?.memoryId, expectedUpdated: saved?.updated }
  expect((await call(page, 'delete_memory', { ...target, expectedUpdated: 0 })).isError).toBe(true)
  const matches = async () =>
    (await call(page, 'list_memories', { projectId, forQuestion: '分析假设' })).structuredContent
  expect(JSON.stringify(await call(page, 'find_actions', { query: '匹配记忆' }))).toContain(
    'vell_list_memories',
  )
  expect(await matches()).toMatchObject({ total: 0 })
  await page.locator('#left').getByRole('button', { name: '写作', exact: true }).click()
  expect(await matches()).toMatchObject({ total: 1, module: 'write', items: [{ id: saved?.memoryId }] })
  expect(JSON.stringify(await call(page, 'find_actions', { query: '本会话 暂停记忆' }))).toContain(
    'vell_set_memory_pause',
  )
  const pause = (paused: boolean) => call(page, 'set_memory_pause', { ...target, paused })
  expect(
    (await call(page, 'set_memory_pause', { ...target, projectId: 'other', paused: true })).isError,
  ).toBe(true)
  const review = page.getByRole('dialog', { name: '调整本会话记忆' })
  const skip = pause(true)
  await expect(review).toContainText(args.text)
  await expect(review).toContainText('新对话按原设置使用')
  await page.keyboard.press('Escape')
  expect((await skip).structuredContent?.status).toBe('cancelled')
  expect((await call(page, 'list_memories', { projectId })).structuredContent).toMatchObject({
    items: [{ paused: false }],
  })
  for (const paused of [true, false]) {
    const task = pause(paused)
    await review.getByRole('button', { name: paused ? '暂停自动使用' : '恢复自动使用' }).click()
    expect((await task).structuredContent).toMatchObject({
      status: 'saved',
      paused,
      memoryId: target.memoryId,
      scope: 'write',
    })
    const result = (await call(page, 'list_memories', { projectId })).structuredContent
    expect(result).toMatchObject({ items: [{ paused, updated: saved?.updated, recall: 'always' }] })
    expect(await matches()).toMatchObject({ total: paused ? 0 : 1, module: 'write' })
    expect(JSON.stringify(result)).not.toContain('sessionId')
  }
  const widen = call(page, 'save_memory', { ...target, text: args.text, scope: 'project' })
  await expect(save).toContainText('原适用范围')
  await expect(save).toContainText('写作')
  await expect(save).toContainText('整个项目')
  await page.keyboard.press('Escape')
  expect((await widen).structuredContent?.status).toBe('cancelled')
  const cancelled = call(page, 'delete_memory', target)
  await expect(page.getByRole('dialog', { name: '删除项目记忆' })).toContainText(args.text)
  await page.keyboard.press('Escape')
  expect((await cancelled).structuredContent?.status).toBe('cancelled')
  expect((await call(page, 'list_memories', { projectId })).structuredContent).toMatchObject({
    items: [{ id: target.memoryId, text: args.text, scope: 'write' }],
  })
  const remove = call(page, 'delete_memory', target)
  await button(page, '删除记忆').click()
  expect((await remove).structuredContent).toMatchObject({ deleted: true, status: 'saved' })
  expect((await call(page, 'list_memories', { projectId })).structuredContent?.total).toBe(0)
})

test('MCP 从文献库追加书目与引用，明示文件、校验原文和取消后可复用同一条目', async ({ page }) => {
  await setup(page)
  await preferences(page)
  const projectId = await page.getByLabel('共享范围').inputValue()
  await page.getByLabel('访问权限').selectOption('write')
  await button(page, '开启共享').click()
  await expect(button(page, '停止共享')).toBeVisible()
  await page.keyboard.press('Escape')
  const found = await call(page, 'find_actions', { module: '文献库', query: '追加书目' })
  expect(JSON.stringify(found)).toContain('vell_insert_tex_citation')
  const pdf = metadataPaper('secret.pdf', 'ref')
  const paperId = (
    await call(page, 'import_pdf', { projectId, fileName: pdf.name, base64: pdf.buffer.toString('base64') })
  ).structuredContent?.paperId
  await call(page, 'save_reference', {
    projectId,
    paperId,
    doi,
    title: 'Study',
    authors: 'Julia Fox',
    year: '2024',
  })
  const draftId = (await call(page, 'save_draft', { projectId, tex: linkedMain })).structuredContent?.draftId
  const draft = { projectId, draftId }
  const chapter = { ...draft, fileName: 'eval.tex' }
  const bib = { ...draft, fileName: 'refs.bib' }
  const original = '@book{fox2024,title={First}}'
  await call(page, 'save_draft_file', { ...chapter, text: 'Result. Method.' })
  await call(page, 'save_draft_file', { ...bib, text: original })
  const args = { ...chapter, paperId, afterText: 'Result' }
  for (const invalid of [
    {},
    { paperId: 'unknown' },
    { projectId: 'outside' },
    { bibFile: '../refs.bib' },
    { citationKey: 'fox2024' },
  ])
    expect((await call(page, 'insert_tex_citation', { ...args, ...invalid })).isError).toBe(true)
  const approval = page.getByRole('dialog', { name: '插入 LaTeX 引用' })
  const add = () => call(page, 'insert_tex_citation', { ...args, bibFile: 'refs.bib' })
  const cancelled = add()
  await expect(approval).toContainText('Fox2024-2')
  await expect(approval).toContainText('refs.bib')
  await expect(approval).toContainText('新增书目')
  await expect(approval).toContainText(doi)
  await expect(approval).not.toContainText(String(paperId))
  await page.keyboard.press('Escape')
  expect((await cancelled).structuredContent?.status).toBe('cancelled')
  const read = async (file: object) => (await call(page, 'export_draft', file)).structuredContent?.record
  expect(await read(chapter)).toBe('Result. Method.')
  expect(await read(bib)).toBe(original)
  const done = add()
  await approval.getByRole('button', { name: '插入引用' }).click()
  expect((await done).structuredContent).toMatchObject({
    status: 'saved',
    added: true,
    paperId,
    bibFile: 'refs.bib',
    citationKey: 'Fox2024-2',
  })
  const saved = await read(bib)
  expect(saved).toContain(doi)
  expect(saved).not.toContain('secret.pdf')
  const again = call(page, 'insert_tex_citation', { ...args, afterText: 'Method' })
  await expect(approval).toContainText('沿用书目')
  await approval.getByRole('button', { name: '插入引用' }).click()
  expect((await again).structuredContent).toMatchObject({ added: false, citationKey: 'Fox2024-2' })
  expect(await read(bib)).toBe(saved)
  expect(await read(chapter)).toBe('Result\\cite{Fox2024-2}. Method\\cite{Fox2024-2}.')
  expect(await read({ ...draft, format: 'citation_uses', paperId })).toMatchObject({
    uses: [
      { occurrence: 1, fileName: 'eval.tex' },
      { occurrence: 2, fileName: 'eval.tex' },
    ],
  })
})

for (const mode of ['普通', '按需']) {
  test('MCP 在实验查阅授权期间更新结果，' + mode + '读取要求重选', async ({ page }) => {
    await setup(page)
    await openModelSettings(page)
    await page.getByLabel('仅连接本机模型').uncheck()
    await page.getByLabel('服务地址').fill('https://mock.invalid/v1')
    await page.getByLabel('模型', { exact: true }).fill('remote-test')
    await button(page, '保存设置').click()
    await button(page, '设置').click()
    await page.getByRole('checkbox', { name: '默认允许 Vell 助手读取项目文件' }).uncheck()
    await button(page, 'MCP').click()
    const projectId = await page.getByLabel('共享范围').inputValue()
    await page.getByLabel('访问权限').selectOption('write')
    await button(page, '开启共享').click()
    await expect(button(page, '停止共享')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.evaluate(() => {
      type Bridge = { invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown> }
      const ipc = (window as unknown as { __TAURI_INTERNALS__: Bridge }).__TAURI_INTERNALS__
      const original = ipc.invoke.bind(ipc)
      ipc.invoke = async (cmd, args) => {
        if (cmd === 'start_assistant') sessionStorage.setItem('experiment-request', JSON.stringify(args.request))
        return original(cmd, args)
      }
    })
    const sent = () => page.evaluate(() => sessionStorage.getItem('experiment-request'))
    const trial = await call(page, 'save_run', { projectId, name: 'R28', status: '已记录', result: 'MRR=0.347' })
    const runId = trial.structuredContent?.runId
    expect(runId).toBeTruthy()
    await button(page, '本次资料').click()
    await page.getByRole('checkbox', { name: '实验 · R28', exact: true }).check()
    await button(page, '确认范围').click()
    if (mode === '按需') await page.getByLabel('仅按需读取勾选的实验').check()
    await send(page, '核对勾选的实验')
    const approval = page.getByRole('dialog', { name: '允许查阅所选资料？' })
    await expect(approval).toContainText('本次选择了 1 项资料')
    expect(await sent()).toBeNull()
    const revision = await call(page, 'save_run', { projectId, runId, result: 'MRR=0.811' })
    expect(revision.structuredContent).toMatchObject({ runId })
    await approval.getByRole('button', { name: '允许本次查阅' }).click()
    await expect(page.locator('.exchange').last()).toContainText(/已变[化更]|重新选择/)
    expect(await sent()).toBeNull()
  })
}
