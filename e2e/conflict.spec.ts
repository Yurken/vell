import { openSkill } from './openSkill'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const action = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page) => p.getByLabel('段落正文')
const nav = (p: Page, name: string) => p.locator('#left').getByText(name, { exact: true }).click()
const saved = (p: Page) => expect(p.locator('#left .save-state')).toHaveText('已保存到本机')
async function conflict(page: Page) {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await nav(page, '写作')
  await field(page).fill('共同文本')
  await saved(page)
  const other = await page.context().newPage()
  await other.goto(page.url())
  await expect(field(other)).toHaveValue('共同文本')
  await field(page).fill('甲保留的原件')
  await saved(page)
  await field(other).fill('乙的未保存段落')
  await expect(other.getByRole('alert')).toContainText('另一窗口')
  return other
}

test('双窗口冲突核对期间又有修改，取消仍能续写，重新核对后两稿和原件重启都能找到', async ({ page }) => {
  const b = await conflict(page)
  await action(b, '处理冲突').click()
  const modal = b.getByRole('dialog')
  await expect(modal).toContainText('我的研究（副本）')
  await action(b, '取消').click()
  await field(b).fill('乙追加的方法')
  await action(b, '处理冲突').click()
  await expect(action(b, '另存为项目副本')).toBeEnabled()
  await field(page).fill('甲最终稿')
  await saved(page)
  await action(b, '另存为项目副本').click()
  await expect(modal.getByRole('alert')).toContainText('再次保存')
  await action(b, '重新核对').click()
  await action(b, '另存为项目副本').click()
  await expect(modal).toHaveCount(0)
  await expect(b.locator('#left .proj')).toHaveText('我的研究（副本）')
  await expect(field(b)).toHaveValue('乙追加的方法')
  await field(b).fill('乙的终稿')
  await saved(b)
  await b.reload()
  await expect(field(b)).toHaveValue('乙的终稿')
  await b.locator('#left [data-kind="pdf"]').first().click()
  await expect(b.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await b.locator('#left .proj').click()
  await modal.getByText('我的研究', { exact: true }).click()
  await expect(field(b)).toHaveValue('甲最终稿')
})

test('导出草稿不含设备设置。恢复只使用选中项目和核实过的本机 PDF，原件缺失则拒绝', async ({
  page,
  browser,
}) => {
  const other = await conflict(page)
  const wait = other.waitForEvent('download')
  await action(other, '导出草稿').click()
  const bytes = await readFile(await (await wait).path())
  const payload = JSON.parse(bytes.toString())
  expect(payload.settings).toBeUndefined()
  expect(payload.projects).toHaveLength(1)
  const pick = async (p: Page) => {
    await openSkill(p, '备份与恢复')
    await p
      .getByLabel('选择工作区草稿')
      .setInputFiles({ name: 'Vell-工作区草稿.json', mimeType: 'application/json', buffer: bytes })
    await expect(p.getByRole('checkbox', { name: /我的研究/ })).toBeChecked()
    await action(p, '核对所选项目').click()
  }
  const blank = await browser.newPage()
  try {
    await blank.goto(page.url())
    await pick(blank)
    await expect(blank.getByRole('alert')).toContainText('缺失或校验失败')
    await expect(action(blank, '确认恢复为副本')).toHaveCount(0)
  } finally {
    await blank.close()
  }
  await pick(page)
  await expect(page.getByRole('dialog')).toContainText('原件已在本机核对')
  await action(page, '确认恢复为副本').click()
  await expect(page.locator('#left .proj')).toHaveText('我的研究（副本）')
  await expect(field(page)).toHaveValue('乙的未保存段落')
  await saved(page)
  await page.reload()
  await expect(field(page)).toHaveValue('乙的未保存段落')
})
