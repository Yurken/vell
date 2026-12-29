import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const go = (page: Page, text: string) => page.locator('#left').getByText(text, { exact: true }).click()
const result = '准确率 = 80%'
const citation = (page: Page) => page.locator('.manuscript').getByRole('button', { name: '实验 · 基线' })

async function insert(page: Page) {
  await page.goto('/')
  await go(page, '实验')
  await button(page, '记录实验').click()
  const dialog = page.getByRole('dialog', { name: '记录实验' })
  await dialog.getByLabel('实验名称').fill('基线')
  await dialog.getByRole('textbox', { name: '结果', exact: true }).fill(result)
  await button(page, '保存记录').click()
  await button(page, '基线 · 用于文稿').click()
  await button(page, '插入段落').click()
  await expect(citation(page)).toBeVisible()
}

async function edit(page: Page, field: string, value: string) {
  await go(page, '实验')
  await button(page, '基线').click()
  await button(page, '编辑').click()
  const dialog = page.getByRole('dialog', { name: '编辑实验' })
  await dialog.getByRole('textbox', { name: field, exact: true }).fill(value)
  await button(page, '保存记录').click()
  const detail = page.getByRole('dialog', { name: '运行记录' })
  if (await detail.isVisible()) await detail.getByRole('button', { name: '关闭', exact: true }).click()
  await go(page, '写作')
}

test('撤销实验入稿后，只改日志仍可重做，更改实测则不能重做', async ({ page }) => {
  await insert(page)
  await button(page, '撤销插入').click()
  await edit(page, '运行日志', '补记文件位置')
  await button(page, '重做编辑').click()
  await expect(citation(page)).toBeVisible()
  await button(page, '撤销插入').click()
  await edit(page, '结果', '准确率 = 91%')
  await expect(button(page, '重做编辑')).toBeDisabled()
  await page.getByLabel('段落正文').press('Control+Shift+z')
  await expect(citation(page)).toHaveCount(0)
  await expect(page.getByLabel('段落正文')).toHaveValue('')
})

test('移除最后一处关联后重启，改过结果不能把旧正文重新连到新实验值', async ({ page }) => {
  await insert(page)
  await button(page, '管理段落引用').click()
  await button(page, '移除实验引用 · 基线').click()
  await button(page, '保存引用').click()
  await expect(citation(page)).toHaveCount(0)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(button(page, '撤销修改')).toBeEnabled()
  await edit(page, '结果', '准确率 = 91%')
  await expect(button(page, '撤销编辑')).toBeDisabled()
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await page.getByLabel('段落正文').press('Control+z')
  await expect(citation(page)).toHaveCount(0)
  await expect(page.getByLabel('段落正文')).toHaveValue(result)
})
