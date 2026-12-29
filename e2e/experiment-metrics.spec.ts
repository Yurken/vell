import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function experiments(page: Page) {
  await page.goto('/')
  await page.locator('#left').getByRole('button', { name: /实验/ }).first().click()
}

test('跨多次运行分组加权，保留失败和排除项，逐组写入、回查及撤销', async ({ page }) => {
  await experiments(page)
  const rows = [
    'name,group,seed,samples,unit,reported,accuracy,interpretation,status',
    'A1,基线,3,10,%,74%,70,尚需复核,completed',
    'A2,基线,7,30,%,74%,90,,completed',
    'A3,基线,8,30,%,74%,999,,failed',
    'A4,基线,9,30,%,74%,NaN,,completed',
    'A5,基线,12,30,ms,74%,405,,completed',
    'B1,复现,2,20,%,94%,92,,completed',
  ]
  await page.getByLabel('选择日志文件').setInputFiles({
    name: 'fixture.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(rows.join('\n')),
  })
  await button(page, '导入 6 条').click()
  await button(page, '指标汇总').click()
  await button(page, '全选').click()
  await page.getByLabel('聚合规则').selectOption({ label: '按样本数加权平均' })
  const summary = page.getByRole('table', { name: '分组汇总' })
  const details = page.getByRole('table', { name: '运行明细' })
  await expect(summary).toContainText('85%')
  await expect(summary).toContainText('2 / 5')
  await expect(details).toContainText('尚需复核')
  await expect(details).toContainText('74%')
  await expect(details).toContainText('单位不符')
  await expect(details).toContainText('指标缺失、重复或无效')
  await expect(details).not.toContainText('999')
  await button(page, '排除 A2').click()
  await expect(summary).toContainText('70%')
  await button(page, '恢复纳入 A2').click()
  const download = page.waitForEvent('download')
  await button(page, '导出汇总 CSV').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('按样本数加权平均')
  expect(csv).toContain('单位不符')
  expect(csv).not.toContain('999')
  await button(page, '汇总写入文稿').click()
  await expect(page.getByLabel('汇总段落 1')).toHaveValue(
    /85%.*失败 1 次.*另排除 2 次.*样本数 10、30.*随机种子 3、7/,
  )
  await expect(page.getByLabel('汇总段落 2')).toHaveValue(/92%/)
  await button(page, '插入 2 段').click()
  await expect(page.getByLabel('段落正文')).toHaveCount(2)
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await page.getByText('汇总明细 · 纳入 2/5 次').click()
  await expect(page.getByRole('table', { name: '汇总明细' })).toContainText('单位不符')
  await button(page, '实验 · A3').click()
  await expect(page.getByRole('dialog', { name: '运行记录' })).toContainText('失败')
  await page.keyboard.press('Escape')
  await button(page, '撤销插入').click()
  await expect(page.getByLabel('段落正文')).toHaveCount(1)
  await expect(page.getByLabel('段落正文')).toHaveValue('')
})

test('手工录入单位、种子和样本数，沿用已选对比项', async ({ page }) => {
  await experiments(page)
  await button(page, '记录实验').click()
  const form = page.getByRole('dialog', { name: '记录实验' })
  await form.getByLabel('实验名称').fill('单次验证')
  await form.getByLabel('结果').fill('latency = 0')
  await form.getByText('复现条件与代码').click()
  await form.getByLabel('分组条件').fill('CPU')
  await form.getByLabel('默认单位').fill('ms')
  await form.getByLabel('随机种子').fill('0')
  await form.getByLabel('论文报告值').fill('12 ms')
  await form.getByLabel('研究者解释').fill('零值待核实')
  await form.getByLabel('样本数').fill('20')
  await button(page, '保存记录').click()
  await page.getByRole('checkbox', { name: '对比 单次验证' }).check()
  await button(page, '指标汇总').click()
  await expect(page.getByText('已选 1 条')).toBeVisible()
  await expect(page.getByRole('table', { name: '运行明细' })).toContainText('零值待核实')
  await expect(page.getByRole('table', { name: '分组汇总' })).toContainText('0ms')
  await button(page, '排除 单次验证').click()
  await expect(button(page, '汇总写入文稿')).toBeDisabled()
})
