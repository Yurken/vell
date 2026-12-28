import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const head = (page: Page) => dialog(page, '导入实验记录')
async function experiments(page: Page) {
  await page.goto('/')
  await page.locator('#left').getByRole('button', { name: /^实验/ }).first().click()
}
async function paste(page: Page, raw: string) {
  await button(page, '粘贴实验表格').click()
  await page.getByLabel('实验表格内容').fill(raw)
  await button(page, '预览导入').click()
}
test('粘贴表格、列映射和纠错只导入选中项，重开时识别重复且不覆盖原记录', async ({ page }) => {
  await experiments(page)
  const raw = [
    'name\tseed\t实验组\t测量值\tunit\tstatus\trevision',
    '基线\t7\t甲\t0\t%\tok\tv1',
    '基线\t7\t甲\t0\t%\tok\tv1',
    '待核对\t8\t乙\t11\t\tunknown\tv2',
  ].join('\n')
  await paste(page, raw)
  await head(page).locator('summary').first().click()
  await page.getByLabel('映射 · 测量值').selectOption('result')
  await page.getByLabel('缺省单位').fill('ms')
  await head(page).locator('summary').first().click()
  await expect(head(page)).toContainText('表内重复')
  await expect(head(page)).toContainText('测量值 = 0')
  await expect(head(page)).toContainText('单位 %')
  await expect(head(page)).toContainText('单位 ms')
  await expect(page.getByLabel('导入第 2 条')).not.toBeChecked()
  await expect(page.getByLabel('导入第 3 条')).toBeDisabled()
  await button(page, '导入 1 条').click()
  await expect(page.getByLabel('预览范围')).toHaveValue('errors')
  await expect(head(page)).toContainText('已导入 1 条')
  await button(page, '核对第 3 条').click()
  await dialog(page, '核对第 3 条记录').getByLabel('status', { exact: true }).selectOption('已记录')
  await button(page, '保存修正').click()
  await button(page, '导入 1 条').click()
  await expect(page.locator('.exp-runs tbody tr')).toHaveCount(2)
  await button(page, '待核对').click()
  const details = dialog(page, '运行记录')
  await expect(details).toContainText('测量值 = 11')
  await expect(details).toContainText('ms')
  await details.getByText('运行日志', { exact: true }).click()
  await expect(details.locator('pre')).toContainText('unknown')
  await page.keyboard.press('Escape')
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await paste(page, 'name\tseed\t实验组\t测量值\tunit\tstatus\trevision\n基线\t7\t甲\t0\t%\tok\tv1')
  await head(page).locator('summary').first().click()
  await page.getByLabel('映射 · 测量值').selectOption('result')
  await expect(head(page)).toContainText('项目中已有相同记录')
  await expect(button(page, '导入 0 条')).toBeDisabled()
  await button(page, '取消').click()
  await expect(page.locator('.exp-runs tbody tr')).toHaveCount(2)
})

test('失败记录可新建复跑计划，预期与中断前结果不作为实测，文稿可回查上次失败', async ({ page }) => {
  await experiments(page)
  await paste(
    page,
    'name,seed,group,unit,status,score,failure,environment\n试验 A,7,甲,%,failed,99,显存不足,GPU',
  )
  await button(page, '导入 1 条').click()
  await button(page, '试验 A').click()
  await button(page, '计划复跑').click()
  const editor = dialog(page, '记录实验')
  await expect(editor.getByLabel('实验状态')).toHaveValue('计划中')
  await expect(editor.getByLabel('参数')).toHaveValue('seed = 7')
  await expect(editor.getByLabel('预期结果')).toHaveValue('')
  await expect(editor.getByLabel('运行日志')).toHaveValue('')
  await expect(editor.getByLabel('运行环境')).toHaveValue('GPU')
  await editor.getByLabel('预期结果').fill('score=98%')
  await button(page, '保存记录').click()
  await expect(button(page, '试验 A · 复跑 · 用于文稿')).toHaveCount(0)
  await button(page, '试验 A').click()
  await expect(button(page, '编辑')).toHaveCount(0)
  await button(page, '试验 A · 复跑 · 计划中').click()
  await button(page, '编辑').click()
  const edit = dialog(page, '编辑实验')
  await edit.getByLabel('实验状态').selectOption('已记录')
  await expect(edit.getByLabel('结果', { exact: true })).toHaveValue('')
  await edit.getByLabel('结果', { exact: true }).fill('score=72%')
  await button(page, '保存记录').click()
  await button(page, '试验 A · 复跑 · 用于文稿').click()
  await button(page, '插入段落').click()
  await expect(page.getByLabel('段落正文')).toHaveValue(/score=72%/)
  await page.locator('.manuscript').getByText('实验 · 试验 A · 复跑').click()
  const details = dialog(page, '运行记录')
  await details.getByRole('button', { name: '试验 A', exact: true }).click()
  await expect(details).toContainText('显存不足')
  await expect(details).toContainText('score = 99')
  await details.getByRole('button', { name: '试验 A · 复跑 · 已记录' }).click()
  await expect(details).toContainText('score=72%')
})

test('本地日志读取失败后可重试或重新选择，不会产生半条记录', async ({ page }) => {
  await experiments(page)
  const picker = page.getByLabel('选择日志文件')
  await picker.setInputFiles({
    name: 'malformed.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,score\nA,"0'),
  })
  await expect(dialog(page, '读取日志失败')).toContainText('引号未闭合')
  await button(page, '重试读取').click()
  await expect(dialog(page, '读取日志失败')).toContainText('引号未闭合')
  const selected = page.waitForEvent('filechooser')
  await button(page, '重新选择文件').click()
  await (
    await selected
  ).setFiles({ name: 'clean.csv', mimeType: 'text/csv', buffer: Buffer.from('name,score\nA,0') })
  await button(page, '导入 1 条').click()
  await expect(page.locator('.exp-runs tbody tr')).toHaveCount(1)
  await expect(page.locator('.exp-runs')).toContainText('score = 0')
})
