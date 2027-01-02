import { test, expect, type Page } from '@playwright/test'
import { button, pastePictures, project } from './assistantFixture'

async function fixture(page: Page, options: { automatic?: boolean; reply?: string } = {}) {
  await page.goto('/')
  await button(page, 'Git 仓库').waitFor()
  await page.evaluate(({ automatic, reply }) => {
    const bound = new Set<string>()
    const fallback = (projectId: string) =>
      automatic ? { name: 'Code/Workspace', binding: 'auto-' + projectId, automatic: true } : null
    const dir = { name: 'ranking-experiment', binding: 'test-binding' }
    const history: string[] = []
    const threads = [
      '检查验证集划分与随机种子',
      '比较两组消融实验的结果',
      '整理训练脚本的 Git 改动',
      '运行基线实验',
    ].map((title, i) => ({
      id: 'thread-' + i,
      title,
      updated: Date.now() / 1000 - [70, 86400, 604800, 604800 * 2][i],
    }))
    function note(action: string) {
      history.push(action)
      document.body.dataset.calls = JSON.stringify(history)
    }
    let finish: ((cancelled: boolean, decision?: boolean) => void) | undefined
    let canvasReply: ((result: Record<string, unknown>, ok: boolean) => void) | undefined
    let task: { projectId: string; binding: string } | undefined
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        async invoke(
          command: string,
          args: {
            projectId: string
            prepareProject?: boolean
            previous?: string
            binding: string
            input: {
              type: string
              key?: string
              allow?: boolean
              ok?: boolean
              result?: Record<string, unknown>
            }
            request: {
              type: string
              prompt?: string
              thread?: string
              readOnly?: boolean
              model?: string
              images?: string[]
              canvasTools?: { stream: { properties: Record<string, unknown> } }
            }
            events: { onmessage: (frame: unknown) => void }
          },
        ) {
          if (command === 'plugin:event|listen' || command === 'plugin:event|unlisten') return 1
          if (command === 'assistant_folder') return null
          if (command === 'experiment_directory') {
            if (bound.has(args.projectId)) return dir
            return args.prepareProject ? fallback(args.projectId) : null
          }
          if (command === 'bind_experiment_directory') {
            if (automatic && args.previous !== fallback(args.projectId)?.binding)
              throw Error('wrong previous')
            bound.add(args.projectId)
            return dir
          }
          if (command === 'forget_experiment_directory') {
            bound.delete(args.projectId)
            return fallback(args.projectId)
          }
          if (command === 'open_experiment_directory') {
            if (args.binding !== fallback(args.projectId)?.binding) throw Error('wrong directory')
            note('open workspace')
            return
          }
          if (command === 'set_capture_shortcut') return
          if (command === 'codex_chat') {
            const expected = bound.has(args.projectId) ? dir.binding : fallback(args.projectId)?.binding
            if (!expected || args.binding !== expected) throw Error('invalid binding')
            const r = args.request
            const emit = (event: unknown) => args.events.onmessage(event)
            if (r.type === 'list')
              return {
                threads: automatic && !bound.has(args.projectId) ? [] : threads,
                cursor: null,
                models: [{ id: 'local-model', name: 'Test model', efforts: ['medium', 'high'] }],
              }
            if (r.type === 'read')
              return {
                items: [
                  { kind: 'user', id: 'one', text: threads.find((t) => t.id === r.thread)?.title },
                  { kind: 'answer', id: 'two', text: reply ?? '历史实验结果', done: true },
                ],
              }
            if (r.type === 'archive') {
              note('archive')
              threads.splice(
                threads.findIndex((t) => t.id === r.thread),
                1,
              )
              return
            }
            if (r.type === 'send') {
              if (r.images) {
                if (r.images.some((uri) => !uri.startsWith('data:image/png;base64,')))
                  throw Error('invalid image')
                note('images ' + r.images.length)
              }
              task = { projectId: args.projectId, binding: args.binding }
              note(
                'send ' +
                  r.prompt +
                  ' ' +
                  (r.thread ?? 'new') +
                  ' ' +
                  (r.model ?? 'default') +
                  ' ' +
                  r.readOnly,
              )
              emit({ type: 'thread', id: r.thread || 'new-id', model: r.model || 'local-model' })
              emit({ type: 'context', used: 12000, capacity: 32000 })
              if (r.prompt?.startsWith('在vell画Transformer') || r.prompt === '修改当前图') {
                if (!r.readOnly && !r.canvasTools?.stream.properties.drawing)
                  throw Error('missing canvas tool')
                if (r.readOnly && r.canvasTools) throw Error('tools in read-only mode')
                async function call(name: string, fields: Record<string, unknown>) {
                  return new Promise<Record<string, unknown>>((resolve) => {
                    canvasReply = (result, ok) => {
                      note('canvas ' + ok + ' ' + (result.status ?? 'read'))
                      resolve(result)
                    }
                    emit({ type: 'canvas', name, key: crypto.randomUUID(), args: fields })
                  })
                }
                const run = async () => {
                  if (r.prompt === '修改当前图') {
                    await call('vell_current_diagram', {})
                    return call('vell_edit_diagram', { changes: [{ node: 2, label: '新版编码器' }] })
                  }
                  const first = {
                    part: 1,
                    last: false,
                    title: 'Transformer 架构图',
                    width: 1000,
                    height: 600,
                    cursors: 2,
                    speed: 2,
                    drawing: 'B 100 200 290 120 12 315dc3 eaf0fa\nT 245 260 26 315dc3 b 编码器',
                  }
                  const name = 'vell_stream_diagram'
                  const bad = await call(name, { ...first, projectId: 'outside' })
                  if (!bad.error) throw Error('unexpected access')
                  const result = await call(name, first)
                  if (result.status !== 'drawing') return result
                  await new Promise((resolve) =>
                    window.addEventListener('test-next-part', resolve, { once: true }),
                  )
                  return call(name, {
                    part: result.nextPart,
                    last: true,
                    drawing:
                      'B 610 200 290 120 12 315dc3 eaf0fa\nT 755 260 26 315dc3 b 解码器\nA 315dc3 2 390 260 610 260',
                  })
                }
                return new Promise((resolve, reject) => {
                  finish = (cancelled) => resolve({ cancelled })
                  void run().then((result) => {
                    emit({
                      type: 'item',
                      item: { id: 'answer', kind: 'answer', text: JSON.stringify(result), done: true },
                    })
                    finish = undefined
                    resolve({ cancelled: false })
                  }, reject)
                })
              }
              emit({
                type: 'item',
                item: { id: 'call', kind: 'command', label: 'python score.py', done: false },
              })
              emit({ type: 'delta', id: 'call', delta: '0.93' })
              emit({
                type: 'approval',
                key: 'key',
                file: false,
                command: 'git add score.py',
                reason: '暂存本次修改',
              })
              return new Promise((resolve) => {
                finish = (cancelled, allowed) => {
                  if (!cancelled) {
                    emit({
                      type: 'item',
                      item: { id: 'call', kind: 'command', label: 'python score.py', done: true, exit: 0 },
                    })
                    emit({
                      type: 'item',
                      item: {
                        id: 'answer',
                        kind: 'answer',
                        text: allowed ? '**结果** 已保存' : '已拒绝暂存',
                        done: true,
                      },
                    })
                    emit({ type: 'diff', id: 'turn', text: '+score = 0.93' })
                  }
                  finish = undefined
                  resolve({ cancelled })
                }
              })
            }
          }
          if (command === 'codex_control') {
            // Stopping a running task must still use its original binding after a directory switch.
            if (task?.binding !== args.binding || task.projectId !== args.projectId)
              throw Error('invalid task')
            const { type, key, allow } = args.input
            if (type === 'canvas') {
              canvasReply?.(args.input.result!, !!args.input.ok)
              return
            }
            if (type === 'decide' && key !== 'key') throw Error('wrong approval')
            note(type + ' ' + allow)
            finish?.(type === 'stop', allow)
            return
          }
          throw Error('unexpected command ' + command)
        },
      },
    })
  }, options)
  await page.locator('#left').getByRole('button', { name: '设置', exact: true }).click()
  await page.getByLabel('右栏助手', { exact: true }).click()
  await page
    .getByRole('listbox', { name: '右栏助手选项' })
    .getByRole('option', { name: 'Codex', exact: true })
    .click()
  await expect(page.getByLabel('右栏助手', { exact: true })).toHaveValue('codex')
  await page.keyboard.press('Escape')
  await expect(
    options.automatic
      ? page.getByRole('button', { name: /^本机工作目录 .*Code\/Workspace$/ })
      : button(page, '关联本机代码目录'),
  ).toBeVisible()
  await expect(page.locator('#question')).toHaveCount(0)
  return page.getByLabel('Codex 任务说明')
}
test('Codex 窄栏保持提交号、文件名和短命令完整，超长代码只在自身范围内换行', async ({ page }) => {
  const commit = '0123456789abcdef'.repeat(2) + '01234567'
  const path = 'experiment/' + 'nested/'.repeat(10) + 'results.json'
  const reply = [
    '### 测试与提交',
    '',
    '- **测试**：`python3 -m unittest -v`，7 项全部通过。',
    '- **分支**：`codex/f1-check`，从 `main` 创建。',
    '- **提交号**：`' + commit + '`',
    '- **提交文件**：仅 `experiment.py`、`test_experiment.py`。',
    '',
    '### Git 状态',
    '',
    '```text',
    '## codex/f1-check',
    '?? local-only.txt',
    '?? report.json',
    '```',
    '',
    '仅创建了一次本地提交，未推送。`local-only.txt` 未读取、未修改、未暂存。',
    '',
    '输出路径 `' + path + '`',
  ].join('\n')
  await page.setViewportSize({ width: 1280, height: 1080 })
  await fixture(page, { reply })
  await button(page, '关联本机代码目录').click()
  await button(page, '检查验证集划分与随机种子').click()
  const answer = page.locator('.cx-reply .answer-markdown')
  const code = answer.locator('p code')
  await expect(code.last()).toHaveText(path)
  for (const width of [1280, 1024, 1440]) {
    await page.emulateMedia({ colorScheme: width === 1024 ? 'dark' : 'light' })
    await page.setViewportSize({ width, height: 1080 })
    const lines = await code.evaluateAll((nodes) =>
      nodes.map((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.y))).size
      }),
    )
    expect(lines.slice(0, -1)).toEqual([1, 1, 1, 1, 1, 1, 1])
    expect(lines.at(-1)).toBeGreaterThan(1)
    expect(await page.locator('.cx-log').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  }
  await expect(code.nth(3)).toHaveText(commit)
  await expect(answer.locator('pre code')).toHaveText('## codex/f1-check\n?? local-only.txt\n?? report.json')
  await button(page, '用回复记录实验').press('Enter')
  await expect(page.getByRole('dialog').getByRole('textbox', { name: '结果', exact: true })).toHaveValue(
    reply,
  )
})

test('Codex 粘贴图片保留草稿，首次发送无需确认目录且图片仅附加一次', async ({ page }) => {
  const input = await fixture(page, { automatic: true })
  await input.fill('定位问题')
  expect(await pastePictures(input, 0)).toBe(false)
  await pastePictures(input, 2)
  await expect(page.locator('.chat-images img')).toHaveCount(2)
  await expect(input).toHaveValue('定位问题')
  await button(page, '预览 粘贴图片 1').click()
  await expect(page.getByRole('dialog').getByAltText('粘贴图片 1')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '移除 粘贴图片 1').press('Enter')
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /send/)
  await expect(page.locator('.chat-images img')).toHaveCount(1)
  await pastePictures(input, 5)
  await expect(page.locator('.chat-images img')).toHaveCount(6)
  await input.fill('')
  await expect(input).toHaveAttribute('placeholder', '请解读图片。')
  await button(page, '执行 Codex 任务').click()
  await expect(page.locator('body')).toHaveAttribute('data-calls', /images 6.*send 请解读图片。/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.cx-user')).toContainText('6 张图片')
  await expect(page.locator('.chat-images')).toHaveCount(0)
  await button(page, '拒绝').click()
  await input.fill('继续')
  await input.press('Enter')
  await expect(page.locator('body')).toHaveAttribute('data-calls', /send 继续/)
  expect((await page.locator('body').getAttribute('data-calls'))?.match(/images/g)).toHaveLength(1)
  await button(page, '停止生成').click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 920, height: 630 })
  await pastePictures(input, 12)
  await expect(page.locator('.chat-images img')).toHaveCount(12)
  await button(page, '移除 粘贴图片 12').press('Enter')
  await expect(page.locator('.chat-images img')).toHaveCount(11)
  await expect(page.locator('.chat-image-size')).toContainText(/共 11 张图片.*16 MiB/)
  expect(
    await page.locator('.cx-composer').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await button(page, '新建 Codex 对话').click()
  await expect(page.locator('.chat-images')).toHaveCount(0)
})

test('Codex 切换对话时丢弃尚未读取完成的图片', async ({ page }) => {
  const input = await fixture(page, { automatic: true })
  await page.evaluate(() => {
    const decode = window.createImageBitmap
    window.createImageBitmap = async (source: ImageBitmapSource) => {
      window.createImageBitmap = decode
      const bitmap = await decode(source)
      await new Promise<void>((done) => {
        window.addEventListener('resume-paste', () => done(), { once: true })
        document.body.dataset.paste = 'waiting'
      })
      const close = bitmap.close.bind(bitmap)
      bitmap.close = () => {
        close()
        document.body.dataset.paste = 'finished'
      }
      return bitmap
    }
  })
  await input.fill('未完成的草稿')
  await pastePictures(input)
  await expect(page.locator('body')).toHaveAttribute('data-paste', 'waiting')
  await expect(button(page, '执行 Codex 任务')).toBeDisabled()
  await button(page, '新建 Codex 对话').click()
  await page.evaluate(() => window.dispatchEvent(new Event('resume-paste')))
  await expect(page.locator('body')).toHaveAttribute('data-paste', 'finished')
  await expect(page.locator('.chat-images')).toHaveCount(0)
  await expect(input).toHaveValue('')
  await pastePictures(input)
  await expect(page.locator('.chat-images img')).toHaveCount(1)
})

test('Codex 自动跟随当前项目，已关联目录优先，解除后 Git 和实验同步恢复项目目录', async ({ page }) => {
  const input = await fixture(page, { automatic: true })
  const first = (await project(page)).name
  await expect(button(page, '本机工作目录 ' + first + ' · Code/Workspace')).toBeVisible()
  await button(page, 'Codex 设置').click()
  await button(page, '打开本机目录 · ' + first + ' · Code/Workspace').click()
  await expect(page.locator('body')).toHaveAttribute('data-calls', /open workspace/)
  await button(page, '更换关联目录').click()
  await expect(button(page, '本机工作目录 ranking-experiment')).toBeVisible()
  await expect(page.locator('.cx-history-row')).toHaveCount(3)
  await input.fill('只属于第一个项目的草稿')
  await page.locator('#left .proj').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('项目名称').fill('第二项研究')
  await dialog.getByRole('button', { name: '新建项目', exact: true }).click()
  await expect(button(page, '本机工作目录 第二项研究 · Code/Workspace')).toBeVisible()
  await expect(input).toHaveValue('')
  await expect(page.locator('.cx-history-row')).toHaveCount(0)
  await page.locator('#left .proj').click()
  await dialog.getByRole('button', { name: first, exact: true }).click()
  await expect(button(page, '本机工作目录 ranking-experiment')).toBeVisible()
  await button(page, '查看 Git 仓库').click()
  await expect(button(page, '打开本机目录 · ranking-experiment')).toBeVisible()
  await button(page, 'Codex 设置').click()
  await button(page, '解除关联并使用项目 Code/Workspace').press('Enter')
  await expect(dialog).toContainText('Code/Workspace')
  await page.keyboard.press('Escape')
  await expect(button(page, '打开本机目录 · Code/Workspace')).toBeVisible()
  await expect(button(page, '解除目录关联')).toHaveCount(0)
  await button(page, '实验').click()
  await expect(button(page, 'Code/Workspace')).toBeVisible()
  await expect(page.locator('.cx-history-row')).toHaveCount(0)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 690, height: 680 })
  await button(page, '打开 Codex').click()
  await expect(button(page, '本机工作目录 ' + first + ' · Code/Workspace')).toBeVisible()
  expect(
    await page.locator('.cx-environment').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /send/)
})
async function start(page: Page) {
  const input = await fixture(page)
  await input.fill('测试实验')
  await button(page, '关联本机代码目录').click()
  await expect(page.locator('.cx-history-row')).toHaveCount(3)
  await expect(input).toHaveValue('测试实验')
  await input.press('Enter')
  await expect(button(page, '拒绝')).toBeVisible()
  return input
}

test('Codex 的真实对话布局、历史搜索、恢复、归档和切换', async ({ page }) => {
  const input = await fixture(page)
  const meter = page.locator('.cx-controls').getByRole('button', { name: '上下文用量' })
  await expect(meter).toHaveAttribute('aria-description', /等待 Codex/)
  await button(page, '关联本机代码目录').click()
  await expect(page.locator('.cx-history-row')).toHaveCount(3)
  await button(page, '查看全部（4 个）').click()
  await page.getByLabel('搜索 Codex 对话').fill('基线')
  await page.getByLabel('搜索 Codex 对话').press('Enter')
  await expect(page.locator('.cx-log')).toContainText('历史实验结果')
  await button(page, '运行权限 · 工作区写入').click()
  await page.getByRole('dialog').getByLabel('运行权限').click()
  await page.getByRole('listbox').getByRole('option', { name: '只读' }).click()
  await page.keyboard.press('Escape')
  await button(page, '模型与推理').click()
  await page.getByLabel('Codex 模型').click()
  await page.getByRole('listbox').getByRole('option', { name: 'Test model' }).click()
  await page.keyboard.press('Escape')
  await input.fill('继续')
  await input.press('Enter')
  await expect(page.locator('body')).toHaveAttribute('data-calls', /继续 thread-3 local-model true/)
  await meter.hover()
  const hint = page.getByRole('tooltip')
  await expect(hint).toContainText('38%')
  await expect(hint).toContainText('12,000 / 32,000 Token')
  await expect(hint).toBeInViewport({ ratio: 1 })
  await button(page, '拒绝').click()
  await expect(page.locator('.cx-log')).toContainText('已拒绝暂存')
  await expect(meter).toHaveAttribute('aria-description', /38%/)
  await button(page, '新建 Codex 对话').click()
  await expect(meter).toHaveAttribute('aria-description', /等待 Codex/)
  await button(page, '归档 检查验证集划分与随机种子').focus()
  await page.keyboard.press('Enter')
  await button(page, '取消').click()
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /archive/)
  await button(page, '归档 检查验证集划分与随机种子').click()
  await button(page, '归档').click()
  await expect(page.locator('body')).toHaveAttribute('data-calls', /archive/)
  await expect(page.getByText('检查验证集划分与随机种子')).toHaveCount(0)
  await button(page, 'Codex 设置').click()
  await button(page, '切换回 Vell 助手').click()
  await expect(page.locator('#question')).toBeVisible()
  // Persist an ordinary project change before inspecting an otherwise new database.
  await button(page, '实验').click()
  expect(JSON.stringify(await project(page))).not.toMatch(/test-binding|thread-3|历史实验结果|0\.93/)
})

test('收起右栏、跨模块和展开执行结果保留当前 Codex 任务', async ({ page }) => {
  await start(page)
  await button(page, '加宽右栏').click()
  await expect(page.locator('#shell')).toHaveAttribute('data-codex', 'wide')
  await button(page, '关闭 Codex 右栏').click()
  await expect(page.locator('.codex-panel')).toBeHidden()
  await button(page, '打开 Codex').click()
  await button(page, '实验').click()
  await button(page, '更多右栏功能').click()
  await page.getByRole('menuitem', { name: '计划', exact: true }).click()
  await expect(page.locator('.codex-panel')).toBeHidden()
  await button(page, 'Codex').click()
  await button(page, '允许一次').click()
  await expect(page.locator('.cx-log strong')).toHaveText('结果')
  await page.getByText('python score.py', { exact: true }).click()
  await expect(page.locator('.cx-log details[open]')).toContainText('0.93')
  await page.getByText('本轮文件差异', { exact: true }).click()
  await expect(page.locator('.cx-log details[open]').last()).toContainText('+score = 0.93')
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /stop|send.*send/)
  await button(page, 'Codex 设置').click()
  await button(page, '切换回 Vell 助手').click()
  await button(page, '取消').click()
  await expect(page.locator('.cx-log')).toBeVisible()
  await button(page, 'Codex 设置').click()
  await button(page, '切换回 Vell 助手').click()
  await button(page, '确认切换').click()
  await expect(page.locator('#question')).toBeVisible()
})

test('窄窗暗色可操作，停止、锁定和目录撤销均中断任务', async ({ page }) => {
  const input = await start(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 690, height: 680 })
  // The narrow layout closes the sidebar in a media query change event.
  await button(page, '打开 Codex').click()
  for (const selector of ['.cx-nav', '.cx-bar', '.cx-approval', '.cx-composer', '.cx-controls', '.codex-panel']) {
    await expect(page.locator(selector)).toBeVisible()
    expect(
      await page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
  }
  await button(page, '上下文用量').click()
  await expect(page.getByRole('tooltip')).toContainText('38%')
  await expect(page.getByRole('tooltip')).toBeInViewport({ ratio: 1 })
  await button(page, '停止生成').click()
  await expect(page.getByRole('alert')).toContainText('已停止')
  await input.fill('再试')
  await input.press('Enter')
  await expect(button(page, '拒绝')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('vell-cover')))
  await expect(page.locator('body')).toHaveAttribute('data-calls', /stop.*stop/)
  await expect(page.locator('.cx-log')).toHaveCount(0)
  await page.setViewportSize({ width: 1400, height: 860 })
  await expect(input).toBeVisible()
  await input.fill('第三轮')
  await input.press('Enter')
  await expect(button(page, '拒绝')).toBeVisible()
  await button(page, '实验').click()
  await page
    .locator('#middle')
    .getByRole('button', { name: /解除.*关联/ })
    .click()
  await expect(page.locator('body')).toHaveAttribute('data-calls', /stop.*stop.*stop/)
  await expect(page.locator('.cx-log')).toHaveCount(0)
})

test('附件和听写只写入本地草稿，关闭面板中止听写', async ({ page }) => {
  await page.addInitScript(() => {
    class Voice {
      onresult?: (data: unknown) => void
      start() {
        document.body.dataset.speech = 'started'
        this.onresult?.({ results: [[{ transcript: '检查拟合曲线' }]] })
      }
      abort() {
        document.body.dataset.speech = 'stopped'
      }
    }
    Object.assign(window, { SpeechRecognition: Voice })
  })
  const input = await fixture(page)
  await button(page, '关联本机代码目录').click()
  await expect(page.locator('.cx-history-row')).toHaveCount(3)
  await button(page, '添加上下文').click()
  await page
    .locator('.task-panel input[type="file"]')
    .setInputFiles({ name: 'settings.py', mimeType: 'text/plain', buffer: Buffer.from('seed=44') })
  await button(page, '填入 Codex').click()
  await expect(input).toHaveValue(/seed=44/)
  await button(page, '语音输入').click()
  await button(page, '取消').click()
  await expect(page.locator('body')).not.toHaveAttribute('data-speech', 'started')
  await button(page, '语音输入').click()
  await button(page, '开始听写').click()
  await expect(input).toHaveValue(/检查拟合曲线/)
  await button(page, '关闭 Codex 右栏').click()
  await expect(page.locator('body')).toHaveAttribute('data-speech', 'stopped')
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /send/)
  await button(page, '打开 Codex').click()
  await expect(input).toHaveValue(/seed=44/)
})

test('Codex 收到前半张 Transformer 就上画布，后一批接着绘制，保存回传后可原位修改', async ({ page }) => {
  const input = await fixture(page, { automatic: true })
  await page.locator('#left').getByRole('button', { name: '绘图', exact: true }).click()
  await button(page, '文件').click()
  await page.getByRole('menuitem', { name: '新建画布', exact: true }).click()
  const blank = (await project(page)).plotId
  await input.fill('在vell画Transformer的架构图')
  await input.press('Enter')
  const live = page.getByRole('region', { name: 'Vell 正在绘图' })
  await expect(live.locator('[data-cursor] > svg').first()).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(live.getByLabel('绘图光标')).toHaveValue('2')
  await expect(live.getByLabel('绘制速度')).toHaveValue('2')
  await expect(live).toContainText('编码器')
  await expect(live).not.toContainText('解码器')
  await expect(button(page, '停止生成')).toBeVisible()
  await expect(live).toContainText('等待下一批图元')
  expect(JSON.stringify((await project(page)).plots)).not.toContain('编码器')
  await page.evaluate(() => window.dispatchEvent(new Event('test-next-part')))
  await expect(live.locator('[data-cursor] > svg').first()).toBeVisible()
  await expect(live).toContainText('编码器')
  await expect(live).toContainText('解码器')
  await expect(page.locator('body')).toHaveAttribute(
    'data-calls',
    /canvas false read.*canvas true drawing.*canvas true saved/,
  )
  await expect(button(page, '文字 · 解码器')).toBeVisible()
  expect((await project(page)).plotId).toBe(blank)
  await button(page, '撤销绘图更改').click()
  await expect(page.locator('[data-node]')).toHaveCount(0)
  await button(page, '重做绘图更改').click()
  await input.fill('修改当前图')
  await input.press('Enter')
  await button(page, '允许查看').click()
  await expect(live).toBeVisible()
  await expect(button(page, '文字 · 新版编码器')).toBeVisible()
})

test('Codex 接管时拦住后续批次，交还后从手改稿接着画，撤销只撤回续画', async ({ page }) => {
  const input = await fixture(page, { automatic: true })
  await input.fill('在vell画Transformer')
  await input.press('Enter')
  const live = page.locator('.drawing-live')
  await expect(live).toContainText('等待下一批图元')
  await button(page, '接管画布').click()
  await expect(page.locator('.cx-canvas')).toContainText('等待你交还画布')
  await button(page, '文字 · 编码器').dblclick()
  await page.getByLabel('元素文字').fill('手动改名')
  await page.getByLabel('元素文字').press('Enter')
  await page.evaluate(() => window.dispatchEvent(new Event('test-next-part')))
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await expect(live).toHaveCount(0)
  await expect(button(page, '文字 · 手动改名')).toBeVisible()
  await expect(button(page, '文字 · 解码器')).toHaveCount(0)
  await button(page, '让 AI 继续').press('Enter')
  await expect(live).toContainText('手动改名')
  await expect(button(page, '文字 · 解码器')).toBeVisible()
  await expect(button(page, '文字 · 手动改名')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-calls', /canvas true saved/)
  expect((await project(page)).plots).toHaveLength(1)
  await button(page, '撤销绘图更改').click()
  await expect(button(page, '文字 · 手动改名')).toBeVisible()
  await expect(button(page, '文字 · 解码器')).toHaveCount(0)
})

test('Codex 最后一批绘制中可以再次接管，停止任务仍保留手改和已完成部分', async ({ page }) => {
  const input = await fixture(page, { automatic: true })
  await input.fill('在vell画Transformer')
  await input.press('Enter')
  const live = page.locator('.drawing-live')
  await expect(live).toContainText('等待下一批图元')
  await button(page, '接管画布').click()
  await button(page, '让 AI 继续').click()
  await expect(live).toContainText('等待下一批图元')
  await button(page, '暂停绘制').click()
  await page.evaluate(() => window.dispatchEvent(new Event('test-next-part')))
  await button(page, '绘制下一步').click()
  await button(page, '接管画布').click()
  await button(page, '文字 · 编码器').dblclick()
  await page.getByLabel('元素文字').fill('留下我的改动')
  await page.getByLabel('元素文字').press('Enter')
  await button(page, '停止生成').click()
  await expect(button(page, '让 AI 继续')).toHaveCount(0)
  await expect(button(page, '文字 · 留下我的改动')).toBeVisible()
  await expect(page.locator('[data-node]')).toHaveCount(3)
  await expect(page.locator('[data-edge]')).toHaveCount(0)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(button(page, '文字 · 留下我的改动')).toBeVisible()
})

test('Codex 生成中停止或取消绘图不会写入迟到的下一批', async ({ page }) => {
  const input = await fixture(page, { automatic: true })
  await input.fill('在vell画Transformer')
  await input.press('Enter')
  await expect(page.locator('.drawing-live')).toContainText('等待下一批图元')
  await button(page, '取消绘制').click()
  await page.evaluate(() => window.dispatchEvent(new Event('test-next-part')))
  await expect(page.locator('body')).toHaveAttribute('data-calls', /canvas true cancelled/)
  await input.fill('在vell画Transformer')
  await input.press('Enter')
  await expect(page.locator('.drawing-live')).toBeVisible()
  await button(page, '停止生成').click()
  await expect(page.locator('.drawing-live')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('test-next-part')))
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /canvas true saved/)
  expect((await project(page)).plots ?? []).toHaveLength(0)
})
