import { test, expect, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const modal = (p: Page) => p.getByRole('dialog', { name: '发现文献' })
const topic = (p: Page, name: string) => modal(p).getByRole('button', { name: new RegExp('^' + name) })
const watch = (p: Page) => topic(p, '领域动态')
const requests = (p: Page) => p.evaluate(() => JSON.parse(sessionStorage.getItem('checked-searches') ?? '[]'))
const save = (p: Page) => expect(p.locator('#left .save-state')).toHaveText('已保存到本机')

async function prepare(page: Page) {
  await page.goto('/')
  await page
    .locator('#left')
    .getByRole('button', { name: /^文献库/ })
    .click()
  await button(page, '发现文献').click()
  await button(page, 'Crossref').click()
  for (const name of ['不查此项', '主题甲', '主题乙']) {
    await modal(page).getByLabel('检索词', { exact: true }).fill(name)
    await button(page, '关注检索').click()
  }
  await watch(page).click()
  await expect(button(page, '全选主题')).toHaveCount(0)
  await button(page, '联网检索设置').click()
  await page.getByLabel('允许手动联网检索文献').check()
  await button(page, '保存设置').click()
  await expect(button(page, '全选主题')).toBeVisible()
}

async function mock(page: Page, pause = false) {
  await page.evaluate((pause) => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command: string, args: { query: string }) {
          if (command === 'plugin:event|listen' || command === 'plugin:event|unlisten') return 1
          if (command !== 'search_papers') throw new Error(command)
          const calls: string[] = JSON.parse(sessionStorage.getItem('checked-searches') ?? '[]')
          const { query } = args
          calls.push(query)
          sessionStorage.setItem('checked-searches', JSON.stringify(calls))
          if (pause)
            await new Promise<void>((resolve) =>
              window.addEventListener('release-test', () => resolve(), { once: true }),
            )
          const n = calls.filter((q) => q === query).length
          if (query === '连续更新') {
            const items = Array.from({ length: 20 }, (_, i) => ({
              title: ['批次' + n + '文献' + i],
              DOI: '10.0000/' + n + '-' + i,
            }))
            return JSON.stringify({ message: { items } })
          }
          if (query === '主题乙' && n === 1) throw Error('服务暂不可用')
          const items =
            query === '主题甲'
              ? n === 1
                ? [
                    { title: ['论文一'], DOI: '10.0000/a', abstract: '摘要内容' },
                    { title: ['论文二'], DOI: '10.0000/b' },
                  ]
                : [{ title: ['新增论文'], DOI: '10.0000/c' }]
              : [{ title: ['主题乙论文'], DOI: '10.0000/d' }]
          return JSON.stringify({ message: { items } })
        },
      },
    })
  }, pause)
}

test('手动检查多个主题，失败续跑不重复查询，离线接续过滤和勾选后直接加入对比', async ({ page }) => {
  await prepare(page)
  await mock(page)
  await modal(page).getByLabel('检查主题 · 主题甲').check()
  await modal(page).getByLabel('检查主题 · 主题乙').check()
  expect(await requests(page)).toEqual([])
  await button(page, '检查更新 · 2').click()
  await expect(topic(page, '主题乙')).toContainText('检索失败')
  await expect(watch(page)).toContainText('领域动态 · 2')
  expect(await requests(page)).toEqual(['主题甲', '主题乙'])
  await topic(page, '主题甲').click()
  const scope = modal(page).getByLabel('结果范围')
  await scope.selectOption('abstract')
  await expect(modal(page).locator('.lib-choice')).toHaveCount(1)
  await modal(page).getByRole('checkbox', { name: '论文一' }).check()
  await save(page)
  await page.reload()
  await button(page, '发现文献').click()
  await mock(page)
  await expect(scope).toHaveValue('abstract')
  await expect(modal(page).getByRole('checkbox', { name: '论文一' })).toBeChecked()
  expect(await requests(page)).toEqual(['主题甲', '主题乙'])
  await watch(page).click()
  await button(page, '重试失败项 · 1').click()
  await expect(watch(page)).toContainText('领域动态 · 3')
  await expect(button(page, '重试失败项 · 1')).toHaveCount(0)
  expect(await requests(page)).toEqual(['主题甲', '主题乙', '主题乙'])
  await topic(page, '主题甲').click()
  await button(page, '刷新 Crossref').click()
  await expect(modal(page)).toContainText('新出现 1 条')
  await expect(modal(page).getByRole('checkbox', { name: '论文一' })).toBeChecked()
  await scope.selectOption('unread')
  await expect(modal(page).locator('.lib-choice')).toHaveCount(3)
  await button(page, '标为已读 · 论文二').click()
  await expect(modal(page).locator('.lib-choice')).toHaveCount(2)
  await modal(page).getByRole('checkbox', { name: '新增论文' }).check()
  await button(page, '加入并对比').click()
  await expect(page.locator('.lib-table')).toContainText('论文一')
  await expect(page.locator('.lib-table')).toContainText('新增论文')
  await expect(page.locator('.lib-table')).not.toContainText('论文二')
  await expect(page.locator('.lib-matrix-progress')).toContainText('全文 0 · 仅摘要 1 · 仅书目 1')
  await button(page, '选择文献').click()
  await button(page, '发现文献').click()
  await expect(scope).toHaveValue('unread')
  await expect(modal(page).locator('.lib-choice')).toHaveCount(0)
  await expect(watch(page)).toContainText('领域动态 · 1')
  expect(await requests(page)).toEqual(['主题甲', '主题乙', '主题乙', '主题甲'])
})

test('批量检查停止后忽略迟到的回复，后续检索不会发出', async ({ page }) => {
  await prepare(page)
  await mock(page, true)
  await button(page, '全选主题').click()
  await button(page, '检查更新 · 3').click()
  await button(page, '停止检索').click()
  await page.evaluate(() => window.dispatchEvent(new Event('release-test')))
  await expect(button(page, '检查更新 · 3')).toBeEnabled()
  await expect(topic(page, '主题乙')).toContainText('尚未检索')
  await expect(button(page, '重试失败项 · 1')).toHaveCount(0)
  expect(await requests(page)).toEqual(['主题乙'])
})

test('撤回联网授权仍能查看缓存，临时检索勾选后再关注也能恢复', async ({ page }) => {
  await prepare(page)
  await mock(page)
  await button(page, 'Crossref').click()
  await modal(page).getByLabel('检索词', { exact: true }).fill('临时主题')
  await button(page, '在 Crossref 检索').click()
  await modal(page).getByRole('checkbox', { name: '主题乙论文' }).check()
  await button(page, '关注检索').click()
  await expect(modal(page).getByRole('checkbox', { name: '主题乙论文' })).toBeChecked()
  await modal(page).getByRole('button', { name: '关闭' }).click()
  await openModelSettings(page)
  await page.getByLabel('允许手动联网检索文献').uncheck()
  await button(page, '保存设置').click()
  await save(page)
  await page.reload()
  await button(page, '发现文献').click()
  await mock(page)
  await expect(modal(page).getByRole('checkbox', { name: '主题乙论文' })).toBeChecked()
  await expect(button(page, '刷新 Crossref')).toHaveCount(0)
  await modal(page).getByLabel('检索词', { exact: true }).press('Enter')
  await watch(page).click()
  await expect(modal(page).getByRole('button', { name: /检查更新|重试失败项/ })).toHaveCount(0)
  expect(await requests(page)).toEqual(['临时主题'])
})

test('超过单次检索范围时保留前一批未读条目和上次筛查页码', async ({ page }) => {
  await prepare(page)
  await mock(page)
  await button(page, 'Crossref').click()
  await modal(page).getByLabel('检索词', { exact: true }).fill('连续更新')
  await button(page, '关注检索').click()
  await button(page, '刷新 Crossref').click()
  await expect(watch(page)).toContainText('领域动态 · 20')
  await button(page, '刷新 Crossref').click()
  await expect(watch(page)).toContainText('领域动态 · 40')
  await modal(page).getByLabel('结果范围').selectOption('unread')
  await button(page, '下一页').click()
  const item = modal(page).getByRole('checkbox', { name: '批次1文献17', exact: true })
  await item.check()
  await save(page)
  await page.reload()
  await button(page, '发现文献').click()
  await expect(modal(page).getByLabel('结果范围')).toHaveValue('unread')
  await expect(item).toBeChecked()
  await expect(button(page, '下一页')).toBeDisabled()
  await expect(button(page, '加入项目 · 1')).toBeEnabled()
  expect(await requests(page)).toEqual(['连续更新', '连续更新'])
})
