import { expect, test } from '@playwright/test'
import { button, setup, send, calls, project, reads } from './assistantFixture'

test('项目内多页单次授权，自动按需读取并隔离历史，不附加未读取的出处', async ({ page }) => {
  await setup(page)
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await send(page, '既有问题')
  await expect(page.getByText('合成回复 1', { exact: true })).toBeVisible()
  await button(page, '本次资料').click()
  await button(page, '文件').click()
  await page.getByLabel('从项目选择 PDF').selectOption({ index: 1 })
  const range = page.getByLabel('多页范围')
  await range.fill('1-999')
  await button(page, '勾选多页').click()
  await expect(page.getByText(/请填写有效页码/)).toBeVisible()
  await range.fill('6-7,7')
  await button(page, '勾选多页').click()
  await expect(page.getByText('已选择 2 页', { exact: true })).toBeVisible()
  await button(page, '确认范围').click()
  const scope = page.getByLabel('仅按需读取勾选的文献页与实验')
  await expect(scope).toHaveCount(0)
  expect(await calls(page)).toHaveLength(1)
  await send(page, '核对研究设计')
  await expect(page.getByRole('dialog', { name: '发送预览' })).toHaveCount(0)
  await expect(scope).toHaveCount(0)
  await expect(page.getByText('合成回复 2', { exact: true })).toBeVisible()
  const data = await project(page)
  const req = (await calls(page))[1] as {
    prompt: string
    history: unknown[]
    corpus?: { pages: { paperId: string; page: number; text: string }[] }
  }
  expect(req.prompt).toContain('read_location')
  expect(req.history).toEqual([])
  expect(req.corpus).toBeUndefined()
  expect((await reads(page)).map((p) => p.page)).toEqual([6, 7])
  expect(JSON.stringify(req)).not.toContain(data.papers[0].id)
  expect(data.messages[1].materialSources?.map((s) => s.page)).toEqual([6, 7])
  expect(data.messages[1].source).toBeUndefined()
  await send(page, '后续问题')
  expect((await calls(page))[2]).not.toHaveProperty('corpus')
  expect(JSON.stringify((await calls(page))[2])).not.toContain('核对研究设计')
})
