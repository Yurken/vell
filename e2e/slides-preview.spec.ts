import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { project } from './assistantFixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('dialog', { name: '生成 PPT' })
const selector = (page: Page) => panel(page).getByLabel('选择文稿')
const body = (page: Page) => page.getByLabel('段落正文')
const lead = '🔬' + '研究'.repeat(79) + '一'
const rest = '第二页对应的段落内容。'.repeat(7)
const title = '阶段汇报'

async function setup(page: Page) {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('文稿标题').fill(title)
  await body(page).fill(lead + rest)
  await button(page, '文稿').click()
  await button(page, '新建文稿').click()
  await page.getByLabel('文稿标题').fill(title)
  await body(page).fill('仍在撰写的另一份工作稿。')
  await body(page).press('ArrowLeft')
  await page.locator('#left .nav').filter({ hasText: '工具' }).first().click()
  const saved = await project(page)
  await button(page, '生成 PPT').click()
  await expect(selector(page)).toHaveValue(saved.draftId)
  await expect(selector(page).locator('option')).toHaveText(['阶段汇报（1）', '阶段汇报（2）'])
  await selector(page).selectOption({ label: '阶段汇报（1）' })
  await expect(panel(page)).toContainText('含封面共 3 页')
  return saved
}

test('同名稿件按选择导出，预览、取消及导出不切换正在编辑的文稿或光标', async ({ page }) => {
  const before = await setup(page)
  await panel(page).locator('summary').nth(1).click()
  await expect(panel(page).getByText(rest, { exact: true })).toBeVisible()
  await button(page, '取消').click()
  await expect(panel(page)).toHaveCount(0)
  await button(page, '生成 PPT').click()
  await expect(selector(page)).toHaveValue(before.draftId)
  await selector(page).selectOption({ label: '阶段汇报（1）' })
  await expect(panel(page).locator('details[open]')).toHaveCount(0)
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, '导出 PowerPoint').click()])
  const entries = unzipSync(await readFile(await file.path()))
  expect(strFromU8(entries['ppt/slides/slide1.xml'])).toContain(title)
  expect(strFromU8(entries['ppt/slides/slide2.xml'])).toContain(lead)
  expect(strFromU8(entries['ppt/slides/slide3.xml'])).toContain(rest)
  for (const [path, bytes] of Object.entries(entries))
    if (path.endsWith('.xml')) expect(strFromU8(bytes)).not.toMatch(/另一份工作稿|阶段汇报（1）/)
  await button(page, '取消').click()
  const after = await project(page)
  expect(after.draftId).toBe(before.draftId)
  expect(after.drafts).toEqual(before.drafts)
})

test('从拆页后的内容回查，仅在明确定位时切稿并选中该页对应的原文', async ({ page }) => {
  const before = await setup(page)
  const item = panel(page).locator('details').nth(1)
  await item.locator('summary').click()
  await item.getByRole('button', { name: '查看第 1 段' }).click()
  await expect(panel(page)).toHaveCount(0)
  await expect(body(page)).toBeFocused()
  await expect(body(page)).toHaveValue(lead + rest)
  await expect
    .poll(() =>
      body(page).evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
    )
    .toBe(rest)
  const after = await project(page)
  expect(after.draftId).toBe(before.drafts[0].id)
  expect(after.drafts[1]).toEqual(before.drafts[1])
})
