import { expect, test, type Page } from '@playwright/test'
import type { Workspace } from '../src/shared/model'
import { readFile } from 'node:fs/promises'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const scroll = (p: Page) => p.locator('#middle > .scroller')
const top = (p: Page) => scroll(p).evaluate((el) => el.scrollTop)
const rows = (p: Page) => p.locator('.lib-entry')
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
const main = '文献库页码'
const matrix = '文献对比页码'
async function jump(p: Page, name: string, n: number) {
  const field = p.getByLabel(name, { exact: true })
  await field.fill(String(n))
  await field.press('Enter')
  await expect(field).toHaveValue(String(n))
}
async function load(p: Page) {
  await p.goto('/')
  await p.getByText(/打开示例文献/).click()
  await expect(p.locator('.rd-sheet canvas')).toBeVisible()
  await nav(p, '文献库')
  await expect(rows(p)).toHaveCount(1)
  await expect(p.locator('#left .save-state')).toHaveText('已保存到本机')
  await p.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('vell-local')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('state', 'readwrite')
          const store = tx.objectStore('state')
          const get = store.get('workspace')
          tx.onabort = () => reject(tx.error)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          get.onsuccess = () => {
            const w = JSON.parse(get.result.data) as Workspace
            const p = w.projects[0]
            const real = p.papers[0]
            p.papers = Array.from({ length: 2500 }, (_, i) => ({
              ...real,
              id: i === 520 ? real.id : (i + 1).toString(16).padStart(64, '0'),
              title: '样本文献 ' + String(i + 1).padStart(4, '0'),
              authors: 'Authors',
              year: '2024',
              result: '结果 ' + (i + 1),
            }))
            p.topics = Array.from({ length: 502 }, (_, i) => ({
              id: 'id' + i,
              name: '主题' + (i + 1),
              entryIds: [p.papers[i].id],
            }))
            p.topics[501].parentId = p.topics[500].id
            p.libraryCollapsed = ['id500']
            store.put({ revision: get.result.revision + 1, data: JSON.stringify(w) }, 'workspace')
          }
        }
      }),
  )
  await p.reload()
  await expect(rows(p)).toHaveCount(50)
}
test('2500 篇文献直接跳页、回原文与切换项目，保留位置、排序和过滤，跨页整理不截断', async ({ page }) => {
  await load(page)
  await page.getByLabel('筛选文献').fill('样本')
  await page.getByLabel('文献排序').selectOption('title')
  await jump(page, main, 11)
  await expect(rows(page).first()).toContainText('样本文献 0501')
  const paper = rows(page).filter({ hasText: '样本文献 0521' }).locator('.lib-open')
  await paper.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await expect.poll(() => top(page)).toBeGreaterThan(700)
  const offset = await top(page)
  await paper.click()
  await expect(page.locator('.rd-page canvas')).toBeVisible()
  await button(page, '后退').click()
  await expect(page.getByLabel(main)).toHaveValue('11')
  await expect.poll(() => top(page)).toBe(offset)
  await page.locator('.proj').click()
  await page.getByLabel('项目名称').fill('其他研究')
  await page.getByRole('dialog').getByText('新建项目').click()
  await expect(page.locator('.proj')).toContainText('其他研究')
  await page.locator('.proj').click()
  await page.getByRole('dialog').getByText('我的研究').click()
  await expect(page.getByLabel(main)).toHaveValue('11')
  await expect.poll(() => top(page)).toBe(offset)
  await expect(page.getByLabel('筛选文献')).toHaveValue('样本')
  await expect(page.getByLabel('文献排序')).toHaveValue('title')
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.getByLabel(main)).toHaveValue('11')
  await expect.poll(() => top(page)).toBe(offset)
  await button(page, '批量整理').click()
  await button(page, '全选当前结果').click()
  await expect(page.getByRole('dialog')).toContainText('已选 2500 / 2500')
  await jump(page, '批量整理页码', 50)
  await expect(page.locator('.lib-batch-list input:checked')).toHaveCount(50)
  await page.getByLabel('批量标签').fill('跨页整理')
  await button(page, '应用更改').click()
  await jump(page, main, 50)
  await expect(rows(page).last()).toContainText('跨页整理')
  await button(page, '文献主题').click()
  await jump(page, '主题页码', 11)
  await expect(button(page, '主题501')).toBeVisible()
  await page.getByLabel('搜索主题').fill('501 502')
  await button(page, '主题501 / 主题502').click()
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page)).toContainText('样本文献 0502')
  await button(page, '文献主题').click()
  await expect(page.getByLabel('主题页码')).toHaveValue('11')
  await button(page, '全部主题').click()
  await expect(page.getByLabel(main)).toHaveValue('1')
  await button(page, '文献主题').click()
  await jump(page, '主题页码', 10)
  await button(page, '主题483').click()
  await button(page, '文献主题').click()
  await expect(button(page, '主题483')).toBeInViewport()
})
test('900 × 600 对比表保留两轴位置，全表导出包含首尾和当前页', async ({ page }) => {
  await load(page)
  await page.setViewportSize({ width: 900, height: 600 })
  await jump(page, main, 2)
  await button(page, '对比文献').click()
  await expect(page.locator('.lib-table tbody tr')).toHaveCount(50)
  await jump(page, matrix, 11)
  const table = page.locator('.lib-overflow')
  const real = table.getByText('样本文献 0521', { exact: true })
  await real.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await table.evaluate((el) => (el.scrollLeft = 80))
  const x = await table.evaluate((el) => el.scrollLeft)
  expect(x).toBeGreaterThan(0)
  const y = await top(page)
  expect(y).toBeGreaterThan(0)
  await real.click()
  await expect(page.locator('.rd-page canvas')).toBeVisible()
  await button(page, '后退').click()
  await expect(page.getByLabel(matrix)).toHaveValue('11')
  await expect.poll(() => top(page)).toBe(y)
  await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBe(x)
  expect(await scroll(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2)
  await button(page, '后退').click()
  await expect(page.getByLabel(main)).toHaveValue('2')
  await page.getByRole('button', { name: /^对比文献/ }).click()
  await expect(page.getByLabel(matrix)).toHaveValue('11')
  await expect.poll(() => top(page)).toBe(y)
  await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBe(x)
  const waiting = page.waitForEvent('download')
  await button(page, '导出 Markdown').click()
  const text = await readFile(await (await waiting).path(), 'utf8')
  for (const n of ['0001', '0521', '2500']) expect(text).toContain('样本文献 ' + n)
})
