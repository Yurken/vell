import { expect, test, type Page } from '@playwright/test'

async function configure(page: Page, model: string) {
  await page.getByRole('button', { name: '模型设置', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await dialog.getByLabel('模型', { exact: true }).fill(model)
  await dialog.getByRole('button', { name: '保存设置' }).click()
}

// Keep browser storage and real Tauri Channel ordering. Only the assistant transport is simulated.
async function installTransport(page: Page) {
  await page.evaluate(() => {
    type Request = {
      taskId: string
      sessionId: string
      projectId: string
      history: unknown[]
      prompt: string
      page?: { text: string }
    }
    const calls: Request[] = []
    const hooks = new Map<number, (x: unknown) => void>()
    let seq = 0
    let cancel: () => void = () => {}
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(callback: (raw: unknown) => void) {
          hooks.set(++seq, callback)
          return seq
        },
        unregisterCallback(id: number) {
          hooks.delete(id)
        },
        async invoke(name: string, args: { request: Request; onEvent: { id: number } }) {
          if (name === 'stop_assistant') {
            cancel()
            return
          }
          if (name !== 'start_assistant') throw Error(name)
          const request = args.request
          calls.push(request)
          sessionStorage.setItem('test-calls', JSON.stringify(calls))
          const cb = hooks.get(args.onEvent.id)!
          const emit = (index: number, event: object) => cb({ index, message: { ...request, ...event } })
          emit(0, { type: 'started' })
          if (request.prompt === '暂停')
            return new Promise<void>((resolve) => {
              cancel = () => {
                emit(1, { type: 'cancelled' })
                resolve()
              }
            })
          emit(
            1,
            request.prompt === '读取'
              ? { type: 'tool', name: 'read_page' }
              : { type: 'delta', text: '模型回复' },
          )
          emit(3, { type: 'done' })
          cb({ index: 4, end: true })
          setTimeout(
            () =>
              emit(2, { type: 'proposal', proposalId: request.taskId, text: '建议段落' + request.prompt }),
            80,
          )
        },
      },
    })
  })
}
async function send(page: Page, prompt: string) {
  const field = page.getByLabel('询问 Vell', { exact: true })
  await field.fill(prompt)
  await field.press('Enter')
}
test('流式提案晚于命令返回，拒绝不写入，改动后需复核，采纳可撤销', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill('原文')
  await configure(page, 'first')
  await installTransport(page)
  await send(page, '第一段')
  await page.getByRole('button', { name: '拒绝', exact: true }).click()
  await expect(page.getByLabel('段落正文')).toHaveValue('原文')
  await send(page, '第二段')
  await expect(page.getByRole('button', { name: '预览插入' })).toBeVisible()
  await page.getByLabel('段落正文').fill('手动更新')
  await page.getByRole('button', { name: '预览插入' }).click()
  const approve = page.getByRole('button', { name: '插入段落', exact: true })
  await expect(approve).toBeDisabled()
  await page.getByLabel('已核对当前段落').check()
  await approve.click()
  await expect(page.getByLabel('段落正文')).toHaveCount(2)
  await expect(page.getByLabel('段落正文').last()).toHaveValue('建议段落第二段')
  await page.locator('#right').getByRole('button', { name: 'Vell', exact: true }).click()
  await expect(page.getByText('已采纳')).toHaveCount(1)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.getByRole('button', { name: '预览插入' })).toHaveCount(0)
  await page.getByRole('button', { name: '撤销插入' }).click()
  await expect(page.getByLabel('段落正文')).toHaveValue('手动更新')
})
test('模型切换隔离历史，停止前锁定设置', async ({ page }) => {
  await page.goto('/')
  await configure(page, 'first')
  await installTransport(page)
  await send(page, '本机问题')
  await expect(page.getByText('建议段落本机问题')).toBeVisible()
  await send(page, '暂停')
  await page.locator('#left').getByText('设置', { exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/请先停止当前任务/)).toBeVisible()
  await page.getByRole('button', { name: '停止', exact: true }).click()
  await expect(page.getByText('任务已停止')).toBeVisible()
  await configure(page, 'second')
  await send(page, '新问题')
  await expect(page.getByText('建议段落新问题')).toBeVisible()
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('test-calls')!))
  expect(calls[1].history).toHaveLength(2)
  expect(calls[2].history).toHaveLength(0)
})
test('选句授权不随翻页扩大，未读页面不被引用', async ({ page }) => {
  await page.goto('/')
  await configure(page, 'first')
  await page.getByText(/打开示例文献/).click()
  const num = page.getByLabel('页码', { exact: true })
  await num.fill('7')
  await num.press('Enter')
  const selection = page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' })
  const select = async () => {
    await selection.selectText()
    await page.locator('.rd-popup').getByText('询问 Vell').click()
    await expect(page.getByLabel('仅选区')).toBeChecked()
  }
  await select()
  await page.getByRole('button', { name: '取消选区' }).click()
  await expect(page.locator('.scope input')).not.toBeChecked()
  await select()
  await num.fill('6')
  await num.press('Enter')
  await expect(num).toHaveValue('6')
  await expect(page.locator('.scope input')).not.toBeChecked()
  await expect(page.locator('.rd-text span').first()).toBeVisible()
  await installTransport(page)
  await page.locator('.scope input').check()
  await send(page, '不读')
  await expect(page.getByText('建议段落不读')).toBeVisible()
  await expect(page.locator('#right .cite')).toHaveCount(0)
  await expect(page.locator('.scope input')).not.toBeChecked()
  await page.locator('.scope input').check()
  await send(page, '读取')
  await expect(page.locator('#right .cite')).toContainText('第 6 页')
  await page
    .locator('.exchange')
    .filter({ hasText: '建议段落读取' })
    .getByRole('button', { name: '预览插入' })
    .click()
  await expect(page.getByRole('button', { name: '插入段落与引用' })).toBeEnabled()
})
