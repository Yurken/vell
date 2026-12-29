import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Workspace } from '../src/shared/model'
import { project, question } from './assistantFixture'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const go = (page: Page, name: string) => button(page.locator('#left'), name).click()
const reply = (page: Page) => page.getByRole('textbox', { name: '回复草稿', exact: true })
const paragraph = (page: Page) => page.getByLabel('关联段落', { exact: true })
const metric = (page: Page) => dialog(page, '引用指标汇总')
const preview = (box: Locator) => box.getByRole('region', { name: '追加预览' })
const calculation = (box: Locator) => box.getByRole('checkbox', { name: '计算过程', exact: true })
const samples = (box: Locator) => box.getByRole('checkbox', { name: '每次样本数', exact: true })
const checked = (box: Locator) => box.getByRole('checkbox', { name: '已核对差异', exact: true })
const save = (box: Locator) => button(box, '追加到回复')
const opinion = '请说明 accuracy 的汇总依据。'
const original = '感谢审稿人的建议。\n我们已说明样本来源。'
const summary = 'accuracy 为 85%（按样本数加权平均，纳入 2 次）。'
const formula = '(70% × 10 + 90% × 30) ÷ (10 + 30) = 85%。'
const detailed = summary + '\n' + formula

async function setup(page: Page) {
  await page.goto('/')
  await go(page, '实验')
  await page.getByLabel('选择日志文件').setInputFiles({
    name: 'private-measurements.csv',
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
  const body = await page.getByLabel('汇总段落 1').inputValue()
  expect(body).toMatch(/85%.*按样本数加权平均.*纳入 2\/5 次.*样本数 10、30/)
  await button(page, '插入 1 段').click()
  await expect(page.getByLabel('段落正文')).toHaveValue(body)
  await go(page, '投稿')
  await button(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('计算方法')
  await button(page, '保存投稿').click()
  await button(page, '保存送审稿').click()
  await button(dialog(page, '送审稿'), '关闭').click()
  await button(page, '添加意见').click()
  await page.getByLabel('审稿意见原文').fill(opinion)
  await button(page, '保存意见').click()
  await reply(page).fill(original)
  return body
}

async function chooseParagraph(page: Page) {
  await button(page, '核对材料').click()
  const view = dialog(page, '核对材料')
  await view.getByLabel('筛选核对材料').fill('accuracy')
  await view.getByRole('radio', { name: '选择段落 · 第 1 段', exact: true }).check()
  await button(view, '引用汇总').click()
  return metric(page)
}

async function expectReply(page: Page, addition: string) {
  const text = original + '\n\n' + addition
  const field = reply(page)
  await expect(field).toHaveValue(text)
  await expect(field).toBeFocused()
  await expect
    .poll(() => field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]))
    .toEqual([text.length, text.length])
  return text
}

test('从核对材料追加加权计算，原关联实验保持，重启去重，归档后不随正文变化', async ({ page }) => {
  const body = await setup(page)
  const linked = page.getByLabel('关联实验', { exact: true })
  await linked.selectOption({ label: 'A2' })
  const runId = await linked.inputValue()
  const box = await chooseParagraph(page)
  await expect(box.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(checked(box)).toHaveCount(0)
  await expect(preview(box)).toHaveText(summary)
  await calculation(box).check()
  await expect(samples(box)).toBeChecked()
  await expect(samples(box)).toBeDisabled()
  await expect(preview(box)).toHaveText(detailed)
  await save(box).click()
  const text = await expectReply(page, detailed)
  await expect(linked).toHaveValue(runId)
  await expect(question(page)).toHaveValue('')
  await expect(page.locator('.assistant-files, .exchange')).toHaveCount(0)
  const saved = await project(page)
  const source = saved.submissions[0].snapshot!.blocks[0]
  expect(source.text).toBe(body)
  expect(source.metricSummary?.rows.map((row) => row.reason)).toEqual([
    '',
    '',
    '失败',
    '单位不符',
    '手动排除',
  ])
  expect(saved.submissions[0].comments[0]).toMatchObject({
    reply: text,
    blockId: source.id,
    runId,
    resolved: false,
  })
  expect(saved.messages).toHaveLength(0)
  await page.reload()
  await expect(reply(page)).toHaveValue(text)
  await expect(paragraph(page)).toHaveValue(source.id)
  await button(page, '引用汇总').click()
  await calculation(box).check()
  await expect(save(box)).toBeDisabled()
  await button(box, '取消').click()
  await button(page, '新建返修轮次').click()
  await button(page, '开始下一轮').click()
  await button(page, '打开文稿').click()
  await page.getByLabel('段落正文').fill(body.replace('85%', '67%'))
  await go(page, '投稿')
  await button(page, '上一轮').click()
  await expect(reply(page)).not.toBeEditable()
  await expect(reply(page)).toHaveValue(text)
  await expect(button(page, '引用汇总')).toHaveCount(0)
  await expect(button(page, '核对材料')).toHaveCount(0)
  const archive = page.locator('details').filter({ hasText: '归档时的指标汇总' })
  await archive.getByText('归档时的指标汇总', { exact: true }).click()
  await expect(archive).toContainText(detailed)
  await expect(archive).not.toContainText('67%')
  const old = (await project(page)).submissions.find((entry) => entry.id === saved.submissions[0].id)!
  expect(old.comments[0].reviewed?.metricSummary).toEqual(source.metricSummary)
})

test('取消不绑定段落，重新打开不保留计算选项，只把明确授权的审稿意见带入 Vell', async ({ page }) => {
  await setup(page)
  const box = await chooseParagraph(page)
  await calculation(box).check()
  await expect(preview(box)).toHaveText(detailed)
  await button(box, '取消').click()
  const view = dialog(page, '核对材料')
  await button(view, '引用汇总').click()
  await expect(calculation(box)).not.toBeChecked()
  await expect(preview(box)).toHaveText(summary)
  await samples(box).check()
  await expect(preview(box)).toHaveText(summary + '\n每次样本数为 10、30。')
  await page.keyboard.press('Escape')
  await button(view, '交给 Vell').click()
  const consent = dialog(page, '选择核对资料')
  await consent.getByLabel('审稿意见', { exact: true }).check()
  await button(consent, '带入 Vell').click()
  await button(page, '本次资料').click()
  const scope = dialog(page, '本次资料')
  await scope.getByRole('button', { name: /^范围预览/ }).click()
  await expect(scope).toContainText(opinion)
  await expect(scope).not.toContainText(/85%|70%|90%|82%|405|999|随机种子|每次样本数|private-|感谢审稿人/)
  await page.keyboard.press('Escape')
  await expect(reply(page)).toHaveValue(original)
  await expect(paragraph(page)).toHaveValue('')
  await expect(page.locator('.exchange')).toHaveCount(0)
})

test('关联段落手改数字须先核对差异，默认仅追加原汇总结果与规则', async ({ page }) => {
  const body = await setup(page)
  await paragraph(page).selectOption({ index: 1 })
  await button(page, '定位段落').click()
  await page.getByLabel('段落正文').fill(body.replace('85%', '70%'))
  await button(page, '后退').click()
  await button(page, '引用汇总').click()
  const box = metric(page)
  await expect(box).toContainText('正文数值或单位与汇总不一致')
  await expect(preview(box)).toHaveText(summary)
  await expect(save(box)).toBeDisabled()
  await checked(box).check()
  await save(box).click()
  await expectReply(page, summary)
  await expect(page.getByLabel('关联实验', { exact: true })).toHaveValue('')
})

// Simulate an earlier client that could still change observations after inserting a summary.
async function changeObservation(page: Page) {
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
          const state = tx.objectStore('state')
          const read = state.get('workspace')
          read.onsuccess = () => {
            const record = read.result
            const data = JSON.parse(record.data) as Workspace
            const active = data.projects.find((item) => item.id === data.active)!
            active.runs.find((run) => run.name === 'A1')!.result = 'accuracy = 50'
            state.put({ ...record, data: JSON.stringify(data) }, 'workspace')
          }
        }
      }),
  )
  await page.reload()
}

test('纳入实验后续变化须核对，引用原计算过程不重算或覆盖新实测', async ({ page }) => {
  await setup(page)
  await paragraph(page).selectOption({ index: 1 })
  await changeObservation(page)
  await button(page, '引用汇总').click()
  const box = metric(page)
  await expect(box).toContainText('纳入的实验记录已变化')
  await box.getByText('汇总明细 · 纳入 2/5 次').click()
  const table = box.getByRole('table', { name: '汇总明细' })
  const row = table.getByRole('row').filter({ hasText: 'A1' })
  await expect(row).toContainText('当前记录已变化')
  await expect(row).toContainText('70%')
  await button(table, '实验 · A1').click()
  const current = dialog(page, '运行记录')
  await expect(current).toContainText('accuracy = 50')
  await button(current, '关闭').click()
  await expect(row).toContainText('70%')
  await expect(checked(box)).not.toBeChecked()
  await checked(box).check()
  await expect(save(box)).toBeEnabled()
  await calculation(box).check()
  await expect(checked(box)).not.toBeChecked()
  await expect(save(box)).toBeDisabled()
  await expect(preview(box)).toHaveText(detailed)
  await checked(box).check()
  await save(box).click()
  await expectReply(page, detailed)
  const saved = await project(page)
  expect(saved.runs.find((run) => run.name === 'A1')?.result).toBe('accuracy = 50')
  expect(saved.submissions[0].snapshot!.blocks[0].metricSummary?.value).toBe(85)
})
