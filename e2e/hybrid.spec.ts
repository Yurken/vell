import { test, expect, type Page } from '@playwright/test'
import { fillNote } from './noteEditor'
const modal = (p: Page) => p.getByRole('dialog', { name: '搜索项目' })
const click = (p: Page, title: string) => modal(p).getByRole('button', { name: title, exact: true }).click()
async function search(p: Page, q: string) {
  await p.keyboard.press('Control+k')
  await modal(p).getByRole('searchbox').fill(q)
}

test('索引复用、清除与原文片段直接入稿，定位不丢', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await search(page, '仅有摘要，待核对')
  await page.getByLabel('检索 PDF 全文').check()
  await expect(
    modal(page)
      .getByRole('button', { name: /第 7 页/ })
      .first(),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await search(page, '仅有摘要，待核对')
  await page.getByLabel('检索 PDF 全文').check()
  await expect(modal(page)).toContainText('复用 1 篇索引')
  await modal(page)
    .locator('.search-entry')
    .filter({ hasText: '第 7 页' })
    .getByLabel('查看片段')
    .first()
    .click()
  await expect(modal(page).locator('.search-fragment')).toContainText(/仅有摘要/)
  await click(page, '用于文稿')
  await page.getByRole('button', { name: '插入段落与引用' }).click()
  await expect(page.getByLabel('段落正文')).toHaveValue(/仅有摘要/)
  await page.locator('.paragraph .cite').click()
  await expect(page.getByLabel('页码', { exact: true })).toHaveValue('7')
  await expect(page.locator('.rd-marks span').first()).toBeVisible()
  await search(page, '仅有摘要，待核对')
  await click(page, '混合检索')
  await click(page, '清除索引')
  await click(page, '确认清除')
  await expect(modal(page)).toContainText('索引已清除')
  await page.getByLabel('检索 PDF 全文').check()
  await expect(modal(page)).toContainText('已读取 1/1 篇')
  await expect(modal(page)).not.toContainText('复用 1 篇索引')
})

async function embeddingBridge(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (command: string, args: { input: string[]; model: string; port: number }) => {
          if (command !== 'local_embeddings') throw Error(command)
          const requests = JSON.parse(sessionStorage.getItem('vectorLog') || '[]')
          requests.push(args)
          sessionStorage.setItem('vectorLog', JSON.stringify(requests))
          if (args.model === 'delay' && requests.length === 2)
            await new Promise<void>((resolve) => {
              Object.assign(window, { finishBatch: resolve })
            })
          if (args.model === 'bad') throw '本机服务离线'
          return args.input.map((t) => (t.includes('速度') ? [0, 1] : [1, 0]))
        },
      },
    })
  })
}
const getRequests = (p: Page) =>
  p.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem('vectorLog') || '[]') as {
        model: string
        port: number
        input: string[]
      }[],
  )
test('手动混合检索可找到同义表述，复用索引、失败回退，并由用户确认带给 Vell', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill('不属于笔记范围的文稿')
  await page.locator('#left .nav').filter({ hasText: '笔记' }).first().click()
  const add = page.getByRole('button', { name: '新建笔记', exact: true })
  await add.click()
  await fillNote(page, '精度有提高')
  await add.click()
  await fillNote(page, '速度有变化')
  await embeddingBridge(page)
  await search(page, '准确率')
  await click(page, '混合检索')
  await page.getByLabel('检索范围').getByRole('button', { name: '笔记', exact: true }).click()
  await page.getByLabel('本机向量模型').fill('local-test')
  expect(await getRequests(page)).toHaveLength(0)
  await click(page, '运行混合检索')
  await expect(modal(page).locator('.search-entry')).toHaveCount(1)
  await expect(modal(page).locator('.search-entry')).toContainText('精度有提高')
  const sent = await getRequests(page)
  expect(sent[0]).toEqual({ model: 'local-test', port: 11434, input: ['准确率'] })
  expect(sent[1].input.sort()).toEqual(['速度有变化', '精度有提高'].sort())
  await click(page, '查看片段')
  await click(page, '加入本次资料')
  await modal(page).getByRole('searchbox').fill('精度')
  await click(page, '运行混合检索')
  await expect(modal(page)).toContainText('复用 2 段')
  expect(await getRequests(page)).toHaveLength(3)
  await page.getByLabel('本机向量模型').fill('bad')
  await click(page, '运行混合检索')
  await expect(modal(page)).toContainText('保留关键词结果')
  await expect(modal(page).locator('.search-entry')).toContainText('精度有提高')
  await click(page, '交给 Vell')
  await expect(page.locator('.assistant-files')).toContainText('精度有提高')
  await expect(page.getByRole('textbox', { name: '询问 Vell', exact: true })).toHaveValue('精度')
})

test('停止混合检索后丢弃在途结果，并停止发送后续段落', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page
    .getByLabel('段落正文')
    .fill(Array.from({ length: 2400 }, (_, i) => '值' + String(i).padStart(4, '0')).join(''))
  await embeddingBridge(page)
  await search(page, '其他')
  await click(page, '混合检索')
  await page.getByLabel('检索范围').getByRole('button', { name: '文稿', exact: true }).click()
  await page.getByLabel('本机向量模型').fill('delay')
  await click(page, '运行混合检索')
  await expect.poll(async () => (await getRequests(page)).length).toBe(2)
  expect((await getRequests(page))[1].input).toHaveLength(16)
  await click(page, '停止检索')
  await page.evaluate(() =>
    (window as Window & typeof globalThis & { finishBatch: () => void }).finishBatch(),
  )
  await expect(modal(page)).toContainText('检索已停止')
  await click(page, '运行混合检索')
  await expect.poll(async () => (await getRequests(page)).length).toBe(5)
  await expect(modal(page)).toContainText('复用 0 段')
})
