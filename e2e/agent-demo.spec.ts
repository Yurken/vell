import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const local = (name: string) => pathToFileURL(resolve(name)).href

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:/, (route) => route.abort())
})

for (const narrow of [false, true]) {
  test('官网示例可按任务查阅和保存对应的结果' + (narrow ? ' · 窄窗' : ''), async ({ page }) => {
    if (narrow) {
      await page.setViewportSize({ width: 414, height: 760 })
      await page.emulateMedia({ colorScheme: 'dark' })
    }
    await page.goto(local('website/index.html'))
    const panel = page.locator('.app-right')
    if (narrow) await page.locator('[data-mpane-btn="chat"]').click()
    await expect(panel).toContainText('示例任务')
    await expect(panel.getByRole('textbox')).toHaveCount(0)
    await panel.getByRole('button', { name: '核对适用范围' }).press('Enter')
    await expect(panel).toContainText('4.2 节')
    await panel.getByRole('button', { name: '对照本机实验' }).click()
    await expect(panel).toContainText('2 条实验记录')
    await panel.getByRole('button', { name: '存为笔记' }).click()
    const stage = page.locator('#app-stage')
    await expect(stage).toContainText('run #042')
    await stage.locator('[data-saved-source="runs"]').click()
    await expect(page.locator('#app-sub-l')).toContainText('实验记录')
  })
}

test('离线原型的预设任务保留草稿，无法执行的说明不生成回答', async ({ page }) => {
  await page.goto(local('prototype/vell.html'))
  const field = page.getByLabel('Vell 任务说明')
  await field.fill('整理补充材料')
  const log = page.locator('#chatlog')
  await page.locator('#right [data-a="ask:2"]').click()
  await expect(log).toContainText('固定生成模型和测试集')
  await expect(field).toHaveValue('整理补充材料')
  await field.press('Enter')
  await expect(page.getByRole('dialog')).toContainText('示例任务')
  await expect(log).not.toContainText('整理补充材料')
})
