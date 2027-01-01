import { expect, test, type Page } from '@playwright/test'
import { button, setup } from './assistantFixture'
import { localSearchModel, localSearchRequests } from './localSearchModel'
import { fillNote } from './noteEditor'

const query = '如何降低推理延迟？'
const caution = '正文匹配的关键词较少，请核对原文。'

async function searchNotes(page: Page) {
  await page.keyboard.press('Control+k')
  const box = page.getByRole('dialog', { name: '搜索项目' })
  const input = box.getByRole('searchbox')
  await expect(input).toBeFocused()
  await button(page, '智能检索').press('Enter')
  await box.getByLabel('检索范围').getByRole('button', { name: '笔记', exact: true }).click()
  await input.fill(query)
  await expect(box).toContainText('已按关键词排序')
  return { box, input, rows: box.locator('.search-entry') }
}

test('排序结果都只匹配标题或少量关键词，展开显示原因并保留原文', async ({ page }, info) => {
  await setup(page)
  await page.locator('.start-list').getByText('新建笔记').click()
  const text = '设备参数说明。推理速度略有提高。'
  await fillNote(page, text)
  await button(page, '新建笔记').click()
  await fillNote(page, '仅供内部参考')
  await page.getByLabel('笔记标题', { exact: true }).fill('降低推理延迟')
  const { box, input, rows } = await searchNotes(page)
  await expect(rows).toHaveCount(2)
  await expect(box).toContainText(caution)
  const title = rows.filter({ hasText: '仅供内部参考' })
  await expect(title.locator('.muted')).toContainText('关键词 · 笔记 · 降低推理延迟')
  await title.getByRole('button', { name: '查看片段' }).press('Enter')
  await expect(title.getByText('仅标题匹配', { exact: true })).toBeVisible()
  await expect(title.locator('.search-fragment > p')).toHaveText('仅供内部参考')
  const few = rows.filter({ hasText: text })
  await few.getByRole('button', { name: '查看片段' }).click()
  await expect(few.getByText('重合词语 · 推理', { exact: true })).toBeVisible()
  await expect(few.locator('.search-fragment > p')).toHaveText(text)
  await info.attach('标题与正文匹配', { body: await box.screenshot(), contentType: 'image/png' })
  await input.fill('「推理速度」')
  await expect(rows).toHaveCount(1)
  await expect(box).not.toContainText(caution)
  await button(page, '查看片段').click()
  await expect(box.locator('.search-overlap')).toHaveCount(0)
})

test('语义候选无共同关键词时仅提醒对应片段 · 暗色窄窗', async ({ page }, info) => {
  await setup(page)
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 535, height: 650 })
  await page.locator('.start-list').getByText('新建笔记').click()
  const related = '降低推理延迟可用算子融合。'
  await fillNote(page, related)
  await button(page, '新建笔记').click()
  const other = '光谱仪校准记录。'
  await fillNote(page, other)
  await localSearchModel(page)
  const { box, rows } = await searchNotes(page)
  await expect(rows).toHaveCount(1)
  expect(await localSearchRequests(page)).toEqual([])
  await button(page, '运行混合检索').press('Enter')
  await expect(rows).toHaveCount(2)
  await expect(box).toContainText('已按混合检索结果排序')
  await expect(box).not.toContainText(caution)
  const mixed = rows.filter({ hasText: related })
  await expect(mixed.locator('.muted')).toHaveText('混合 · 笔记')
  await mixed.getByRole('button', { name: '查看片段' }).click()
  await expect(mixed.locator('.search-overlap')).toHaveCount(0)
  const semantic = rows.filter({ hasText: other })
  await expect(semantic.locator('.muted')).toHaveText('语义 · 笔记')
  await semantic.getByRole('button', { name: '查看片段' }).click()
  await expect(semantic.getByText('与问题没有相同关键词，请核对原文。')).toBeVisible()
  await expect(semantic.locator('.search-fragment > p')).toHaveText(other)
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await info.attach('语义候选窄窗', { body: await box.screenshot(), contentType: 'image/png' })
})
