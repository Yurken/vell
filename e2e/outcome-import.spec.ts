import { test, expect, type Page, type Locator } from '@playwright/test'

const button = (target: Page | Locator, name: string) => target.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const name = '复验计划'
const check = (target: Locator, label: string) => target.getByRole('checkbox', { name: label, exact: true })

async function setup(page: Page) {
  await page.goto('/')
  await page.locator('#left .nav').filter({ hasText: '实验' }).first().click()
  await button(page, '记录实验').click()
  const form = dialog(page, '记录实验')
  await form.getByLabel('实验名称').fill(name)
  await form.getByLabel('实验状态').selectOption('计划中')
  await form.getByLabel('预期结果').fill('accuracy = 97%')
  await form.getByRole('textbox', { name: '参数', exact: true }).fill('分层抽样')
  await form.getByText('复现条件与代码').click()
  await form.getByLabel('随机种子').fill('18')
  await form.getByLabel('论文报告值').fill('accuracy = 87%')
  await expect(button(form, '从结果表填入')).toHaveCount(0)
  await button(form, '保存记录').click()
  await button(page, name).click()
  await button(dialog(page, '运行记录'), '登记结果').click()
  return dialog(page, '登记结果')
}

test('结果表按行预览，显式选择实测与样本，预期值和原日志不进入新运行', async ({ page }) => {
  const form = await setup(page)
  await button(form, '从结果表填入').click()
  const picker = dialog(page, '从结果表填入')
  const data = [
    'name\tstatus\taccuracy\tlatency\tseed\tsamples\tunit\texpected\t报告值\tconfig\tlog',
    '实验甲\tcompleted\t70\t12ms\t7\t20\t%\t95\t92\t原参数\t原日志',
    '未完成\tplanned\t888\t1ms\t3\t22\t%\t95\t92\t原参数\t原日志',
    '中断\tfailed\t999\t2ms\t4\t23\t%\t95\t92\t原参数\t原日志',
    '实验乙\tcompleted\t80\t16ms\t8\t30\t%\t95\t92\t原参数\t原日志',
  ]
  await picker.getByLabel('粘贴结果表').fill(data.join('\n'))
  await button(picker, '预览结果').click()
  const table = picker.getByRole('table', { name: '结果表预览' })
  await expect(table.getByRole('radio', { name: /未完成/ })).toBeDisabled()
  await expect(table.getByRole('radio', { name: /中断/ })).toBeDisabled()
  await expect(table).not.toContainText(/888|999|原参数|原日志/)
  await table.getByRole('radio', { name: /实验甲/ }).check()
  const fill = button(picker, '填入所选字段')
  await expect(fill).toBeDisabled()
  await check(picker, '填入指标 latency').check()
  await table.getByRole('radio', { name: /实验乙/ }).check()
  await expect(check(picker, '填入指标 latency')).not.toBeChecked()
  await expect(picker.getByRole('checkbox')).toHaveCount(5)
  await check(picker, '填入样本数').check()
  await check(picker, '填入默认单位').check()
  await expect(fill).toBeDisabled()
  await check(picker, '填入指标 accuracy').check()
  await page.keyboard.press('Escape')
  await button(dialog(page, '放弃未保存的更改？'), '继续编辑').click()
  await expect(check(picker, '填入指标 accuracy')).toBeChecked()
  await fill.click()
  await expect(form.getByRole('textbox', { name: '结果', exact: true })).toHaveValue('accuracy = 80')
  await expect(form.getByLabel('实验名称')).toHaveValue(name + ' · 第 1 次')
  await expect(form.getByLabel('样本数')).toHaveValue('30')
  await expect(form.getByLabel('默认单位')).toHaveValue('%')
  await expect(form.getByLabel('随机种子')).toHaveValue('18')
  await expect(form.getByLabel('参数')).toHaveValue('分层抽样')
  await expect(form.getByLabel('论文报告值')).toHaveValue('accuracy = 87%')
  await expect(form.getByLabel('运行日志')).toHaveValue('')
  await button(form, '保存记录').click()
  const detail = dialog(page, '运行记录')
  await expect(detail).toContainText('accuracy = 80')
  await expect(detail).not.toContainText(/888|999|原日志|原参数|latency/)
  await button(detail, name).click()
  await expect(detail).toContainText('accuracy = 97%')
  await expect(detail).not.toContainText('accuracy = 80')
})

test('选择 CSV 后检查原结果和种子，保留或替换均由用户决定', async ({ page }) => {
  const form = await setup(page)
  const body = form.getByRole('textbox', { name: '结果', exact: true })
  await body.fill('score = 5')
  const picker = dialog(page, '从结果表填入')
  const replace = dialog(page, '替换已填写的内容？')
  for (const action of ['保留原值', '替换所选字段']) {
    await button(form, '从结果表填入').click()
    await picker.getByLabel('结果表文件').setInputFiles({
      name: 'synthetic.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('name,score,seed,status,score_expected,reported\n"甲,乙",0,0,ok,95,92'),
    })
    await expect(picker).toContainText('甲,乙')
    await expect(picker.getByRole('checkbox')).toHaveCount(2)
    await check(picker, '填入指标 score').check()
    await check(picker, '填入随机种子').check()
    await button(picker, '填入所选字段').click()
    await expect(replace).toContainText('结果、随机种子')
    const changes = replace.getByRole('table', { name: '字段变更' })
    await expect(changes.getByRole('row').nth(1).getByRole('cell')).toHaveText(['score = 5', 'score = 0'])
    await expect(changes.getByRole('row').nth(2).getByRole('cell')).toHaveText(['18', '0'])
    await button(replace, action).click()
    const keep = action === '保留原值'
    await expect(body).toHaveValue(keep ? 'score = 5' : 'score = 0')
    await expect(form.getByLabel('随机种子')).toHaveValue(keep ? '18' : '0')
  }
  await expect(form.getByLabel('论文报告值')).toHaveValue('accuracy = 87%')
  await button(form, '保存记录').click()
  await expect(dialog(page, '运行记录')).toContainText('score = 0')
})
