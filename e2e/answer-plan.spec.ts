import { expect, test, type Page, type Locator } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { mockPaperReads, type PaperRequest } from './assistantFixture'

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const plans = (p: Page) => p.getByRole('region', { name: '研究计划' })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const answer = '先验证训练集与测试集无交叠。\n复测不同阈值的召回率。'
const fragment = '复测不同阈值的召回率。'
const original = '按需询问时间范围或筛选标准，'

async function start(page: Page, { pdf = false, interrupt = false, reply = answer } = {}) {
  await page.goto('/')
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('mock-plan')
  await button(page, '保存设置').click()
  if (pdf) {
    await page.getByText(/打开示例文献/).click()
    await page.locator('.rd-pagenum').fill('7')
    await page.locator('.rd-pagenum').press('Enter')
    await expect(page.locator('.rd-text span').filter({ hasText: original }).first()).toBeVisible()
  }
  await mockPaperReads(page)
  await page.evaluate(
    ({ answer, interrupt }) => {
      const callbacks = new Map<number, (data: unknown) => void>()
      let n = 0
      let cancel: () => void
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          transformCallback(fn: (data: unknown) => void) {
            callbacks.set(++n, fn)
            return n
          },
          unregisterCallback(id: number) {
            callbacks.delete(id)
          },
          async invoke(name: string, args: { request: PaperRequest; onEvent: { id: number } }) {
            if (name === 'stop_assistant') return cancel()
            if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
            if (name !== 'start_assistant') throw Error(name)
            const { request, onEvent } = args
            const callback = callbacks.get(onEvent.id)!
            let index = 0
            const emit = (data: object) => callback({ index: index++, message: { ...request, ...data } })
            emit({ type: 'started' })
            await window.paperReads.run(request, emit)
            emit({ type: 'delta', text: answer })
            if (interrupt)
              return new Promise<void>((resolve) => {
                cancel = () => {
                  emit({ type: 'cancelled' })
                  Object.assign(window, { isTauri: false })
                  resolve()
                }
              })
            emit({ type: 'done' })
            callback({ index, end: true })
            Object.assign(window, { isTauri: false })
          },
        },
      })
    },
    { answer: reply, interrupt },
  )
}

test('复现提纲截取与修订，核对指定原文页后创建计划并记录实验', async ({ page }) => {
  await start(page, { pdf: true })
  await button(page, '研读文献').click()
  await button(page, '范围与语言').click()
  await dialog(page, '研读文献').getByLabel('研读范围').selectOption('range')
  await dialog(page, '研读文献').getByLabel('页数').selectOption('2')
  await button(page, '复现提纲').click()
  await button(dialog(page, '研读对照'), '关闭').click()
  await button(page, '加入研究计划').click()
  const plan = dialog(page, '添加计划')
  const content = plan.getByLabel('计划内容')
  await expect(content).toHaveValue(answer)
  await expect(plan.getByLabel('类型')).toHaveValue('任务')
  await expect(plan.getByLabel('证据关系')).toHaveCount(0)
  await content.press('ControlOrMeta+a')
  await content.press('ArrowRight')
  for (let i = 0; i < fragment.length; i++) await content.press('Shift+ArrowLeft')
  await button(plan, '仅保留选中内容').click()
  await expect(content).toHaveValue(fragment)
  await button(plan, '恢复全文').click()
  await expect(content).toHaveValue(answer)
  await content.fill('按三种阈值复测召回率')
  await plan.getByLabel('类型').selectOption('开放问题')
  await plan.getByLabel('截止日期').fill('2027-03-02')
  await button(plan, '关联本轮原文 · 2').click()
  const review = dialog(page, '核对原文')
  await review.getByLabel('本轮原文').selectOption('1')
  await expect(review.getByLabel('原文 · 第 8 页').locator('canvas')).toBeVisible()
  await expect(review).toContainText('为什么选这个参数？')
  await button(review, '关联为参考').click()
  await expect(plan.getByLabel('证据关系')).toHaveValue('参考')
  await plan.getByLabel('证据关系').selectOption('反例')
  await button(plan, '关联本轮原文 · 1').click()
  await expect(review.getByLabel('本轮原文').locator('option')).toHaveCount(1)
  await expect(review.getByLabel('本轮原文').locator('option')).toContainText('第 7 页')
  await button(review, '取消').click()
  await button(plan, '保存计划').click()
  const detail = plans(page).locator('.relation-body')
  await expect(plans(page).locator('.relation-list [aria-current=true]')).toContainText('开放问题')
  await expect(detail).toContainText('2027-03-02')
  await expect(detail).toContainText('反例')
  await expect(detail.locator('.cite')).toContainText('第 8 页')
  await expect(detail.locator('.cite')).toHaveAttribute('title', '')
  await button(detail, '记录实验').click()
  const experiment = dialog(page, '记录实验')
  await expect(experiment.getByLabel('实验名称')).toHaveValue('按三种阈值复测召回率')
  await expect(experiment.getByLabel('结果', { exact: true })).toHaveValue('')
  await experiment.getByLabel('结果', { exact: true }).fill('召回率 0.82')
  await button(experiment, '保存记录').click()
  await button(detail, '实验 · 按三种阈值复测召回率').click()
  await expect(page.getByRole('dialog')).toContainText('召回率 0.82')
  await page.getByRole('dialog').locator('.cite').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('8')
})

test('历史答复中的摘录保留原句，取消不建计划，也可不附出处', async ({ page }) => {
  await start(page, { pdf: true })
  await page.locator('.rd-text span').filter({ hasText: original }).first().selectText()
  await button(page.locator('.rd-selection'), '解读选区').click()
  await expect(button(page, '加入研究计划')).toBeVisible()
  await button(page, '新会话').click()
  await button(page, '任务记录').click()
  await dialog(page, '任务记录')
    .getByText(/解释这段原文/)
    .click()
  await button(page, '加入研究计划').click()
  const plan = dialog(page, '添加计划')
  await button(plan, '关联本轮原文 · 1').click()
  await expect(dialog(page, '核对原文').locator('.quote')).toHaveText(original)
  await button(page, '关联为参考').click()
  await plan.getByLabel('证据关系').selectOption('支持')
  await button(plan, '取消').click()
  await button(dialog(page, '放弃未保存的更改？'), '继续编辑').click()
  await expect(plan.getByLabel('证据关系')).toHaveValue('支持')
  await button(plan, '取消').click()
  await button(dialog(page, '放弃未保存的更改？'), '放弃更改').click()
  await button(page, '加入研究计划').click()
  await expect(plan.getByLabel('证据关系')).toHaveCount(0)
  await button(plan, '保存计划').click()
  await expect(plans(page).locator('.relation-list button')).toHaveCount(1)
  await expect(plans(page).locator('.relation-body .cite')).toHaveCount(0)
  await button(page, '加入研究计划').click()
  await button(plan, '关联本轮原文 · 1').click()
  await button(page, '关联为参考').click()
  await button(plan, '保存计划').click()
  await expect(plans(page).locator('.relation-list button')).toHaveCount(2)
  await expect(plans(page).locator('.relation-body .cite')).toHaveAttribute('title', original)
  await plans(page).locator('.relation-body .cite').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await expect(page.locator('.rd-marks span').first()).toBeInViewport()
})

test('按回答选区预填计划，修改后单独保存', async ({ page }) => {
  await start(page)
  await page.locator('#question').fill('实验建议')
  await button(page, '执行任务').click()
  await page
    .locator('.exchange p')
    .filter({ hasText: fragment })
    .evaluate((el, fragment) => {
      const node = el.firstChild!
      const range = document.createRange()
      range.setStart(node, node.textContent!.indexOf(fragment))
      range.setEnd(node, node.textContent!.length)
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
    }, fragment)
  await button(page, '加入研究计划').click()
  const content = dialog(page, '添加计划').getByLabel('计划内容')
  await expect(content).toHaveValue(fragment)
  await content.fill(' ')
  await expect(button(page, '保存计划')).toBeDisabled()
  await content.fill('核对标签')
  await button(page, '保存计划').click()
  await expect(plans(page).locator('.relation-body .prose')).toHaveText('核对标签')
  await expect(page.locator('.exchange')).toContainText(fragment)
})

test('跨加粗与列表的选区保留换行，跨出回答的选区回退到原文', async ({ page }) => {
  const reply = '实验建议\n\n- **核对**指标\n- 复测阈值\n- 确认结果'
  await start(page, { reply })
  await page.locator('#question').fill('如何安排实验')
  await button(page, '执行任务').click()
  const entry = page.locator('.exchange')
  await expect(entry.locator('li strong')).toHaveText('核对')
  const select = (from: string) =>
    entry.evaluate((el, selector) => {
      const range = document.createRange()
      range.setStartBefore(el.querySelector(selector)!)
      range.setEndAfter(el.querySelectorAll('li')[1])
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
    }, from)
  await select('.question')
  await button(page, '加入研究计划').click()
  const plan = dialog(page, '添加计划')
  const content = plan.getByLabel('计划内容')
  await expect(content).toHaveValue(reply)
  await button(plan, '取消').click()
  await select('li strong')
  await button(page, '加入研究计划').click()
  await expect(content).toHaveValue(/^核对指标\n+复测阈值$/)
  await button(plan, '恢复全文').click()
  await expect(content).toHaveValue(reply)
})

test('生成中和中止后的部分回答不能加入计划', async ({ page }) => {
  await start(page, { interrupt: true })
  await page.locator('#question').fill('待停止')
  await button(page, '执行任务').click()
  await expect(page.locator('.exchange')).toContainText(fragment)
  await expect(button(page, '加入研究计划')).toHaveCount(0)
  await button(page, '停止').click()
  await expect(page.locator('.exchange')).toContainText('任务已停止')
  await expect(button(page, '加入研究计划')).toHaveCount(0)
})
