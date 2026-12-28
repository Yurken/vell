import { test, expect, type Page } from '@playwright/test'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: '发现文献' })
const query = '中文检索方法'

// Stub only the native Crossref transport after browser storage is initialized.
// A real network request is neither necessary nor authorized for these tests.
async function mockResults(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string, args: Record<string, unknown>) {
          if (command !== 'search_papers') throw Error(command)
          const calls = JSON.parse(sessionStorage.getItem('search-requests') ?? '[]')
          calls.push(args)
          sessionStorage.setItem('search-requests', JSON.stringify(calls))
          if (calls.length === 2) throw '检索未完成'
          const known = { title: ['已有论文'], DOI: '10.0000/a', abstract: '<p>已有摘要</p>' }
          const items = calls.length < 3 ? [known] : [known, { title: ['新论文'], DOI: '10.0000/b' }]
          return JSON.stringify({ message: { items } })
        },
      },
    })
  })
}
const requests = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('search-requests') ?? '[]'))

test('关注仅保存在本机，主动刷新后标注新条目，保留历史筛选理由', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('#left')
    .getByRole('button', { name: /^文献库/ })
    .click()
  await button(page, '发现文献').click()
  await button(page, 'Crossref').click()
  await dialog(page).getByLabel('检索词', { exact: true }).fill(query)
  await button(page, '关注检索').click()
  await expect(dialog(page).getByLabel('已关注')).toHaveValue(query)
  await expect(button(page, '刷新 Crossref')).toHaveCount(0)
  await button(page, '联网检索设置').click()
  await page.getByLabel('允许手动联网检索文献').check()
  await button(page, '保存设置').click()
  await mockResults(page)
  expect(await requests(page)).toEqual([])
  await button(page, '刷新 Crossref').click()
  await expect(dialog(page).locator('.lib-choice')).toHaveCount(1)
  await dialog(page).getByRole('checkbox', { name: '已有论文' }).check()
  await button(page, '加入项目 · 1').click()
  await button(page, '待筛选').click()
  await button(page, '排除').click()
  await page.getByLabel('排除理由').fill('语言不符')
  await button(page, '保存筛选').click()
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await button(page, '发现文献').click()
  await mockResults(page)
  await dialog(page).getByLabel('已关注').selectOption(query)
  expect(await requests(page)).toEqual([{ query }])
  await button(page, '刷新 Crossref').click()
  await expect(dialog(page).getByRole('alert')).toContainText('检索未完成')
  await button(page, '刷新 Crossref').click()
  const known = dialog(page).locator('.lib-choice').filter({ hasText: '已有论文' })
  await expect(known).toContainText('已排除 · 语言不符')
  await expect(known.getByRole('checkbox')).toBeDisabled()
  await expect(dialog(page).locator('.lib-new')).toHaveCount(1)
  await expect(dialog(page).locator('.lib-choice').filter({ hasText: '新论文' })).toContainText('新出现')
  await button(page, '刷新 Crossref').click()
  await expect(dialog(page)).toContainText('新出现 0 条')
  await button(page, '取消关注').click()
  await expect(dialog(page).getByLabel('已关注')).toHaveCount(0)
  expect(await requests(page)).toEqual([{ query }, { query }, { query }, { query }])
})
