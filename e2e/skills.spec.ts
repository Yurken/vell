import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const prompt = (page: Page) => page.getByLabel('询问 Vell', { exact: true })
const manage = (page: Page) => button(page, '提示模板').click()
async function add(page: Page, name: string, text: string, global = false) {
  await button(page, '新建模板').click()
  await page.getByLabel('模板名称').fill(name)
  await page.getByLabel('模板内容').fill(text)
  if (global) await page.getByLabel('保存范围').selectOption('通用')
  await button(page, '保存模板').click()
}

test('项目技能隔离，通用项跨项目可用，复制产生独立副本，停用仅影响指定范围', async ({ page }) => {
  await page.goto('/')
  await manage(page)
  await add(page, '约束', '只讨论项目甲的设计')
  await add(page, '核查术语', '核查{{术语}}', true)
  await page.keyboard.press('Escape')
  const picker = page.locator('#left .proj')
  await picker.click()
  await page.getByLabel('项目名称').fill('项目乙')
  await page.getByRole('dialog').getByRole('button', { name: '新建项目' }).click()
  await manage(page)
  await expect(button(page, '约束')).toHaveCount(0)
  await expect(button(page, '核查术语')).toBeVisible()
  await button(page, '从其他项目复制').click()
  await page.getByLabel('来源项目').selectOption({ label: '我的研究' })
  await page.getByRole('checkbox', { name: '约束' }).check()
  await button(page, '复制所选 · 1').click()
  await button(page, '编辑 约束').click()
  await page.getByLabel('模板内容').fill('修改后的文字')
  await button(page, '保存模板').click()
  await button(page, '停用 约束').click()
  await expect(button(page, '约束')).toBeDisabled()
  await page.keyboard.press('Escape')
  await prompt(page).press('/')
  await expect(button(page, '约束')).toHaveCount(0)
  await button(page, '核查术语').click()
  await page.getByLabel('术语', { exact: true }).fill('观测误差')
  await button(page, '填入问题').click()
  await expect(prompt(page)).toHaveValue('核查观测误差')
  await picker.click()
  await button(page, '我的研究').click()
  await expect(prompt(page)).toHaveValue('')
  await manage(page)
  await button(page, '约束').click()
  await expect(page.getByRole('dialog').locator('.quote')).toHaveText('只讨论项目甲的设计')
})

test('仅导出指定技能，导入先预览，不接纳额外配置，不覆盖内置或已有条目', async ({ page }) => {
  await page.goto('/')
  await prompt(page).fill('私密问题草稿')
  await manage(page)
  await add(page, '请核对', '按表列出{{术语}}')
  await add(page, '不导出的内容', '不能导出本条')
  await button(page, '锁定 请核对').click()
  await button(page, '导出技能').click()
  await page.getByRole('checkbox', { name: '请核对' }).check()
  const saving = page.waitForEvent('download')
  await button(page, '导出所选 · 1').click()
  const file = await saving
  const raw = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(raw).toEqual({
    format: 'vell-skills',
    version: 1,
    templates: [{ name: '请核对', text: '按表列出{{术语}}' }],
  })
  await button(page, '导入技能').click()
  const load = async (data: object) =>
    page.getByLabel('导入技能文件').setInputFiles({
      name: 'skills.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    })
  await load({ ...raw, templates: [{ name: '拒绝', text: '越权', tools: ['shell'] }] })
  await expect(page.getByRole('alert')).toContainText('无法读取')
  await load({
    ...raw,
    templates: [...raw.templates, { name: '请核对', text: '不同正文' }, { name: '核对论据', text: '新文字' }],
  })
  await page.getByRole('checkbox', { name: /全选/ }).check()
  await expect(page.getByRole('dialog')).toContainText('已有相同内容')
  await expect(page.getByRole('dialog')).toContainText('另存为 请核对（2）')
  await button(page, '导入所选 · 2').click()
  await expect(button(page, '解锁 请核对')).toBeVisible()
  await expect(button(page, '请核对（2）')).toBeVisible()
  await expect(button(page, '核对论据（2）')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(prompt(page)).toHaveValue('私密问题草稿')
  await expect(page.locator('.exchange')).toHaveCount(0)
})
