import { expect, test, type Page } from '@playwright/test'
import { button, calls, send, setup } from './assistantFixture'
import type { Corpus } from '../src/features/assistant/corpus'

async function selectRun(page: Page) {
  await button(page, '本次资料').click()
  await page.getByRole('checkbox', { name: '实验 · R28', exact: true }).check()
  await button(page, '确认范围').click()
  await page.getByLabel('仅按需读取勾选的实验').check()
}

test('按需读取实验先确认，拒绝不启动模型，重选后只交付勾选的实验', async ({ page }) => {
  await setup(page, true)
  await button(page, '设置').click()
  await page.getByRole('checkbox', { name: '默认允许 Vell 助手读取项目文件' }).uncheck()
  await page.keyboard.press('Escape')
  await page.locator('#left').getByText('实验', { exact: true }).click()
  for (const [name, result] of [['R28', 'MRR=0.347'], ['另一项实验', 'MRR=0.911']]) {
    await button(page, '记录实验').click()
    const form = page.getByRole('dialog', { name: '记录实验' })
    await form.getByLabel('实验名称').fill(name)
    await form.getByLabel('结果', { exact: true }).fill(result)
    await form.getByLabel('运行日志').fill('仅本机的日志')
    await button(page, '保存记录').click()
  }

  const approval = page.getByRole('dialog', { name: '允许查阅所选资料？' })
  const last = page.locator('.exchange').last()
  await selectRun(page)
  await send(page, '核对勾选的实验')
  await expect(approval.or(last.getByText('合成回复 1', { exact: true }))).toBeVisible()
  expect(await calls(page)).toEqual([])
  await expect(approval).toContainText('本次选择了 1 项资料')
  await expect(button(page, '拒绝')).toBeFocused()
  await button(page, '拒绝').press('Enter')
  await expect(last).toContainText('未授权查阅本次资料')
  expect(await calls(page)).toEqual([])

  await selectRun(page)
  await send(page, '重新核对勾选的实验')
  await expect(approval).toContainText('mock.invalid')
  expect(await calls(page)).toEqual([])
  await button(page, '允许本次查阅').click()
  await expect(last).toContainText('合成回复 1')
  const requests = await calls(page)
  expect(requests).toHaveLength(1)
  const [request] = requests
  expect(request).toMatchObject({ history: [], prompt: '重新核对勾选的实验' })
  expect(request.workspace).toBeUndefined()
  const { corpus } = request as { corpus?: Corpus }
  expect(corpus?.pages).toEqual([])
  expect(corpus?.runs).toEqual([{ label: '实验 · R28', text: expect.stringContaining('MRR=0.347') }])
  expect(JSON.stringify(request)).not.toMatch(/另一项实验|0\.911|仅本机的日志/)
  await send(page, '普通追问')
  await expect(last).toContainText('合成回复 2')
  const followUp = (await calls(page))[1]
  expect(followUp.history).toEqual([])
  expect(followUp).not.toHaveProperty('corpus')
})
