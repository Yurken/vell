import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { openSkill } from './openSkill'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const prompt = (page: Page) => page.getByLabel('Vell 任务说明', { exact: true })
async function manage(page: Page) {
  await prompt(page).press('Control+/')
  await button(page, '管理技能').click()
}

test('未连接模型也能在任务栏打开内置技能，关闭弹窗后保留问题草稿和原页面', async ({ page }) => {
  await page.goto('/')
  await prompt(page).fill('保留我的问题草稿')
  const dialogs = new Map([
    ['论文检索', '发现文献'],
    ['全部文献', '全部项目的文献'],
  ])
  for (const name of [
    '论文检索', 'GitHub 项目', '刊会查询', '专利检索',
    '学术翻译', 'Markdown 整理', '文稿校验', '生成 PPT',
    '快速摘录', '临时阅读', '全部文献', '导出研究资料', '核对资料包', '备份与恢复',
  ]) {
    await openSkill(page, name)
    const panel = page.getByRole('dialog', { name: dialogs.get(name) ?? name, exact: true })
    await expect(panel).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(prompt(page)).toHaveValue('保留我的问题草稿')
    await expect(page.locator('#left .nav[aria-current="page"]')).toHaveAccessibleName('项目概览')
  }
  await openSkill(page, '绘图')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('#left .nav[aria-current="page"]')).toHaveAccessibleName('绘图')
  await expect(prompt(page)).toHaveValue('保留我的问题草稿')
  await expect(page.locator('#right .exchange')).toHaveCount(0)
})

test('技能建议仅出现在斜杠搜索中，选择前不执行，也不发送草稿', async ({ page }) => {
  await page.goto('/')
  const text = '帮我根据这份文稿生成 PPT'
  await prompt(page).fill(text)
  const slides = page.getByRole('dialog', { name: '生成 PPT' })
  await expect(slides).toHaveCount(0)
  await expect(page.locator('.composer').getByRole('button', { name: /技能/ })).toHaveCount(0)
  await prompt(page).press('Meta+/')
  const first = page.locator('.template-entry').first()
  await expect(first).toHaveAccessibleName('生成 PPT')
  await first.click()
  await expect(slides).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(prompt(page)).toHaveValue(text)
  await expect(page.locator('#right .exchange')).toHaveCount(0)
})

test('输入框用加号添加资料，空白行斜杠可直接搜索，网址和路径保留原文', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 620 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const field = prompt(page)
  const toolbar = page.locator('.composer-tools')
  await expect(field).toHaveAttribute('placeholder', /输入 \/ 查找技能/)
  await expect(toolbar.getByRole('button', { name: '技能' })).toHaveCount(0)
  const add = button(page, '本次资料')
  await expect(add.locator('svg.lucide-plus')).toBeVisible()
  await add.click()
  await expect(page.getByRole('dialog', { name: '本次资料' })).toBeVisible()
  await page.keyboard.press('Escape')
  await field.focus()
  const picker = page.getByRole('dialog', { name: '选择技能' })
  await page.keyboard.type('/ppt')
  await expect(picker.getByRole('searchbox')).toHaveValue('ppt')
  await expect(picker.getByRole('button', { name: '生成 PPT' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
  const draft = 'https://example.org/a/b'
  await page.keyboard.type(draft)
  await field.press('Shift+Enter')
  await field.press('/')
  await expect(picker.getByRole('searchbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(field).toHaveValue(draft + '\n')
  await field.fill('/Users/research/Documents')
  await expect(picker).toHaveCount(0)
  await expect(field).toHaveValue('/Users/research/Documents')
  await field.fill('前文后文')
  await field.evaluate((input: HTMLTextAreaElement) => input.setSelectionRange(2, 2))
  await field.press('Control+/')
  await expect(picker.getByRole('searchbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.type('A')
  await expect(field).toHaveValue('前文A后文')
  await field.fill('')
  await page.keyboard.insertText('／')
  await expect(picker.getByRole('searchbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(field).toHaveValue('')
})

test('斜杠技能支持键盘搜索和按范围筛选，科研友链已移除', async ({ page }) => {
  await page.goto('/')
  await prompt(page).press('/')
  const picker = page.getByRole('dialog', { name: '选择技能' })
  const input = picker.getByRole('searchbox')
  await expect(input).toBeFocused()
  await expect(picker.getByText('科研友链')).toHaveCount(0)
  await picker.getByRole('button', { name: '当前项目', exact: true }).click()
  await expect(picker.getByText('没有匹配的技能')).toBeVisible()
  await picker.getByRole('button', { name: '内置', exact: true }).click()
  await input.fill('生成ｐｐｔ')
  await input.press('ArrowDown')
  await expect(picker.getByRole('button', { name: '生成 PPT' })).toHaveAttribute('aria-current', 'location')
  await input.press('Enter')
  await expect(page.getByRole('dialog', { name: '生成 PPT' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(prompt(page)).toHaveValue('')
})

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
  await button(page, '编辑任务说明').click()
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
