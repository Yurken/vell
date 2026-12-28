import { test, expect, type Page } from '@playwright/test'
const md = (name: string, text: string) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const content = (page: Page) => page.getByLabel('笔记内容')
const links = (page: Page) => page.locator('.nt-links')
const rows = (page: Page) => page.locator('.nt-list .nt-item')
const navNotes = (page: Page) => page.locator('#left').getByRole('button', { name: /^笔记/ }).click()

async function load(page: Page, files: ReturnType<typeof md>[]) {
  await page.goto('/')
  await navNotes(page)
  const chooser = page.waitForEvent('filechooser')
  await button(page, '导入 Markdown').click()
  await (await chooser).setFiles(files)
  await expect(rows(page)).toHaveCount(files.length)
}

test('Markdown 批量导入，双向链接、精确标签、导航历史与导出', async ({ page }) => {
  const summary = '# 研究计划\n比较 [[方案甲|甲方法]] 与 [[待补充]]。\n#调研'
  const linked = '---\ntags: [实验, 条件]\n---\n# 方案甲\n条件说明。'
  const files = [md('计划.md', summary), md('方法.md', linked), md('附录.md', '独立正文 #调研补充')]
  await load(page, files)
  await page.getByLabel('Markdown 文件').setInputFiles(files)
  await expect(page.getByText(/跳过 3 条重复笔记/)).toBeVisible()
  await expect(content(page)).toHaveValue(summary)
  await page.getByLabel('筛选标签').selectOption('调研')
  await expect(rows(page)).toHaveCount(1)
  await button(page, '预览').click()
  await page.locator('.nt-preview').getByText('甲方法').click()
  await expect(content(page)).toHaveValue(linked)
  await expect(links(page)).toContainText('反向链接')
  await button(page, '后退').click()
  await expect(content(page)).toHaveValue(summary)
  await expect(page.getByLabel('筛选标签')).toHaveValue('调研')
  await button(page, '前进').click()
  await links(page).getByText('研究计划').click()
  await expect(content(page)).toHaveValue(summary)
  const downloading = page.waitForEvent('download')
  await page.locator('.nt-editor').getByRole('button', { name: '导出 Markdown' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('计划.md')
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  expect(Buffer.concat(chunks).toString()).toBe(summary)
  await links(page).getByText('待补充 · 新建').click()
  await button(page, '新建并打开').click()
  await expect(content(page)).toHaveValue('# 待补充\n\n')
  await expect(links(page)).toContainText('研究计划')
})

test('重名笔记由用户选定，跨重启保留关联并仅将选中资料交给 Vell', async ({ page }) => {
  await load(page, [
    md('目录.md', '# 目录\n[[混合检索]]'),
    md('A.md', '# 混合检索\n版本一'),
    md('B.md', '# 混合检索\n版本二'),
  ])
  await links(page).getByText('混合检索 · 2').click()
  await page
    .getByRole('dialog', { name: '选择同名笔记' })
    .getByText(/版本二/)
    .click()
  await expect(content(page)).toHaveValue(/版本二/)
  await content(page).fill('# 目标方法\n版本二')
  await links(page).getByText('目录').click()
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await links(page).getByText('混合检索').click()
  await expect(content(page)).toHaveValue(/版本二/)
  await button(page, '多选笔记').click()
  await page.getByLabel('选择笔记 · 目标方法').check()
  await page.getByLabel('选择笔记 · 目录').check()
  await button(page, '交给 Vell · 2').click()
  const materials = page.locator('#right .assistant-files')
  await expect(materials.locator('.selected-quote')).toHaveCount(2)
  await expect(materials).toContainText('笔记 · 目标方法')
  await expect(materials).not.toContainText('笔记 · 混合检索')
  await expect(page.locator('#right .exchange')).toHaveCount(0)
  await expect(page.locator('#question')).toBeFocused()
})

test('从编辑器插入链接，普通无来源笔记可用于文稿或准备提问', async ({ page }) => {
  await load(page, [md('关联.md', '# 可引用内容\n正文'), md('附录.md', '独立正文')])
  await content(page).selectText()
  await content(page).press('ArrowRight')
  await button(page, '插入笔记链接').click()
  await page.getByRole('dialog', { name: '插入笔记链接' }).getByText('附录', { exact: true }).click()
  await expect(content(page)).toHaveValue(/正文\[\[附录\]\]/)
  await links(page).getByText('附录').click()
  await expect(content(page)).toHaveValue('独立正文')
  await page.locator('.nt-editor').getByRole('button', { name: '询问 Vell' }).click()
  await expect(page.locator('#right .assistant-files')).toContainText('笔记 · 附录')
  await page.locator('.nt-editor').getByRole('button', { name: '用于文稿' }).click()
  await expect(page.getByLabel('段落预览')).toHaveValue('独立正文')
  await button(page, '插入段落').click()
  await expect(page.locator('.paragraph textarea').last()).toHaveValue('独立正文')
  await expect(page.locator('.paragraph .cite')).toHaveCount(0)
})
