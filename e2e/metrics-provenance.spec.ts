import { expect, test, type Page, type Locator } from '@playwright/test'
import type { Workspace } from '../src/shared/model'

const button = (target: Page | Locator, name: string) => target.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const details = (target: Page | Locator) => target.getByRole('table', { name: '汇总明细' })
const label = '汇总明细 · 纳入 2/5 次'
async function review(page: Page) {
  await button(page, '写作工具').click()
  await button(page, '核对引用').click()
  return dialog(page, '写作工具')
}

// In the isolated test profile, simulate the earlier format allowing linked runs to change.
async function changeRecordedRun(page: Page) {
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('vell-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('state', 'readwrite')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
          const store = tx.objectStore('state')
          const state = store.get('workspace')
          state.onsuccess = () => {
            const record = state.result
            const data = JSON.parse(record.data) as Workspace
            const p = data.projects.find((p) => p.id === data.active)!
            p.runs.find((r) => r.name === 'A1')!.result = 'accuracy = 50'
            store.put({ ...record, data: JSON.stringify(data) }, 'workspace')
          }
        }
      }),
  )
  await page.reload()
}

test('加权汇总贯穿正文核对、送审冻结和原记录回查', async ({ page }) => {
  await page.goto('/')
  await nav(page, '实验')
  await page.getByLabel('选择日志文件').setInputFiles({
    name: 'measurements.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'name,group,seed,samples,unit,accuracy,status',
        'A1,基线,3,10,%,70,completed',
        'A2,基线,7,30,%,90,completed',
        'A3,基线,8,30,%,999,failed',
        'A4,基线,9,30,ms,405,completed',
        'A5,基线,12,30,%,82,completed',
      ].join('\n'),
    ),
  })
  await button(page, '导入 5 条').click()
  await button(page, '指标汇总').click()
  await button(page, '全选').click()
  await page.getByLabel('聚合规则').selectOption({ label: '按样本数加权平均' })
  await button(page, '排除 A5').click()
  await button(page, '汇总写入文稿').click()
  const preview = page.getByLabel('汇总段落 1')
  await expect(preview).toHaveValue(/85%.*按样本数加权平均.*纳入 2\/5 次.*样本数 10、30/)
  const original = await preview.inputValue()
  const changed = original.replace('85%', '70%')
  await preview.fill(changed)
  await expect(page.getByText('汇总数值或单位已修改，请核对。')).toBeVisible()
  await preview.fill(original)
  await button(page, '插入 1 段').click()
  const body = page.getByLabel('段落正文')
  await expect(body).toHaveValue(original)
  await page.getByText(label).click()
  const table = details(page)
  await expect(table.getByRole('row').filter({ hasText: 'A3' })).toContainText('失败')
  await expect(table.getByRole('row').filter({ hasText: 'A4' })).toContainText('单位不符')
  await expect(table.getByRole('row').filter({ hasText: 'A5' })).toContainText('手动排除')
  await expect(table).not.toContainText('999')
  const check = await review(page)
  await expect(button(check, '待核对 · 0')).toBeVisible()
  await expect(check.locator('.cr-choice')).toHaveCount(1)
  await expect(check.locator('.cr-choice')).toContainText(/85%.*70%.*90%/s)
  await expect(check.locator('.cr-choice')).not.toContainText(/999|405ms|82%/)
  await page.keyboard.press('Escape')
  await body.fill(changed)
  await expect(page.locator('.metric-details summary')).toContainText('数值或单位待核对')
  await review(page)
  await expect(button(check, '待核对 · 1')).toBeVisible()
  await expect(check).toContainText('汇总数值或单位待核对')
  await page.keyboard.press('Escape')
  await body.fill(original)
  await nav(page, '投稿')
  await button(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('研究季刊')
  await button(page, '保存投稿').click()
  await button(page, '保存送审稿').click()
  const copy = dialog(page, '送审稿')
  await expect(copy).toContainText('85%')
  await button(copy, '关闭').click()
  await changeRecordedRun(page)
  await button(page, '查看送审稿').click()
  await copy.getByText(label).click()
  await expect(copy).toContainText('85%')
  await expect(copy).not.toContainText('50%')
  const row = details(copy).getByRole('row').filter({ hasText: 'A1' })
  await expect(row).toContainText('当前记录已变化')
  await expect(row).toContainText('70%')
  await expect(details(copy)).toContainText('手动排除')
  await button(copy, '实验 · A1').click()
  await expect(dialog(page, '运行记录')).toContainText('accuracy = 50')
  await page.keyboard.press('Escape')
  await expect(row).toContainText('70%')
  await button(copy, '关闭').click()
  await button(page, '打开文稿').click()
  await expect(body).toHaveValue(original)
  await review(page)
  await expect(check).toContainText('纳入的实验记录已变化')
})
