import { test, expect, type Page } from '@playwright/test'
import { expectNote, fillNote, noteInput, notePosition } from './noteEditor'
const md = (name: string, text: string) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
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

test('正文快捷键切换 Markdown 标记并保持选区，任务回车续写与退出', async ({ page }) => {
  await page.goto('/')
  await navNotes(page)
  await button(page, '新建笔记').click()
  const input = noteInput(page)
  const text = '实验设计'
  await fillNote(page, text)
  await input.press('ControlOrMeta+a')
  for (const [key, marker] of [
    ['b', '**'],
    ['i', '*'],
    ['e', '`'],
  ]) {
    await input.press('ControlOrMeta+' + key)
    await expectNote(page, marker + text + marker)
    await expect
      .poll(() => notePosition(page))
      .toMatchObject({
        anchor: marker.length,
        head: marker.length + text.length,
      })
    await input.press('ControlOrMeta+' + key)
    await expectNote(page, text)
  }
  await fillNote(page, '- [x] 核对样本')
  await input.press('Enter')
  await expectNote(page, '- [x] 核对样本\n- [ ] ')
  await input.press('Enter')
  await expectNote(page, '- [x] 核对样本\n')
})

test('图标切换源码并共享撤销历史，任务勾选、公式和表格保留 Markdown', async ({ page }) => {
  await page.goto('/')
  await navNotes(page)
  await button(page, '新建笔记').click()
  const source = button(page, '查看源码')
  const input = noteInput(page)
  const text = '## **实验**\n\n- [ ] 复核 $x_i$\n\n| 方法 | 误差 |\n| --- | ---: |\n| 基线 | 0.2 |\n\n记录'
  await fillNote(page, text)
  await expect(source).toHaveText('')
  await expect(source.locator('svg.lucide-code-xml')).toHaveCount(1)
  await expect(input.locator('.nt-strong')).toHaveText('实验')
  await expect(input.locator('math')).toBeVisible()
  await input.getByRole('cell', { name: '0.2' }).click()
  await expect(input).toContainText('| 基线 | 0.2 |')
  await input.press('ControlOrMeta+End')
  await expect(input.getByRole('table')).toBeVisible()
  await input.getByRole('checkbox').check()
  const checked = text.replace('[ ]', '[x]')
  await expectNote(page, checked)
  await source.click()
  await expect(input).toContainText('- [x] 复核 $x_i$')
  await expect(input.getByRole('table')).toHaveCount(0)
  await input.press('ControlOrMeta+End')
  await page.keyboard.insertText('补充')
  await expectNote(page, checked + '补充')
  await source.click()
  await expect(input.locator('math')).toBeVisible()
  await input.press('ControlOrMeta+z')
  await expectNote(page, checked)
  await expect(input.getByRole('checkbox')).toBeChecked()
})

test('保留 Markdown 批量导入、双向链接、精确标签和导航历史，编辑区无导出入口', async ({ page }) => {
  const summary = '# 研究计划\n比较 [[方案甲|甲方法]] 与 [[待补充]]。\n#调研'
  const linked = '---\ntags: [实验, 条件]\n---\n# 方案甲\n条件说明。'
  const files = [md('计划.md', summary), md('方法.md', linked), md('附录.md', '独立正文 #调研补充')]
  await load(page, files)
  await page.getByLabel('Markdown 文件').setInputFiles(files)
  await expect(page.getByText(/跳过 3 条重复笔记/)).toBeVisible()
  await expectNote(page, summary)
  await page.getByLabel('筛选标签').selectOption('调研')
  await expect(rows(page)).toHaveCount(1)
  await page.locator('.nt-live .nt-wiki').filter({ hasText: '甲方法' }).click()
  await expectNote(page, linked)
  await expect(links(page)).toContainText('反向链接')
  await button(page, '后退').click()
  await expectNote(page, summary)
  await expect(page.getByLabel('筛选标签')).toHaveValue('调研')
  await button(page, '前进').click()
  await links(page).getByText('研究计划').click()
  await expectNote(page, summary)
  await expect(page.locator('.nt-editor').getByRole('button', { name: '导出 Markdown' })).toHaveCount(0)
  await links(page).getByText('待补充 · 新建').click()
  await button(page, '新建并打开').click()
  await expectNote(page, '# 待补充\n\n')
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
  await expectNote(page, /版本二/)
  await fillNote(page, '# 目标方法\n版本二')
  await links(page).getByText('目录').click()
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await links(page).getByText('混合检索').click()
  await expectNote(page, /版本二/)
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
  await noteInput(page).press('ControlOrMeta+a')
  await noteInput(page).press('ArrowRight')
  await button(page, '插入笔记链接').click()
  await page.getByRole('dialog', { name: '插入笔记链接' }).getByText('附录', { exact: true }).click()
  await expectNote(page, /正文\[\[附录\]\]/)
  await links(page).getByText('附录').click()
  await expectNote(page, '独立正文')
  await page.locator('.nt-editor').getByRole('button', { name: '询问 Vell' }).click()
  await expect(page.locator('#right .assistant-files')).toContainText('笔记 · 附录')
  await page.locator('.nt-editor').getByRole('button', { name: '用于文稿' }).click()
  await expect(page.getByLabel('段落预览')).toHaveValue('独立正文')
  await button(page, '插入段落').click()
  await expect(page.locator('.paragraph textarea').last()).toHaveValue('独立正文')
  await expect(page.locator('.paragraph .cite')).toHaveCount(0)
})
