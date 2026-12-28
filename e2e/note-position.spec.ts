import { expect, test, type Page } from '@playwright/test'
import type { Workspace } from '../src/shared/model'

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const area = (p: Page) => p.getByLabel('笔记内容')
const saved = (p: Page) => expect(p.locator('.save-state')).toHaveText('已保存到本机')
const long =
  '# 长笔记\n' + Array.from({ length: 210 }, (_, i) => '第 ' + i + ' 行正文，记录内容。').join('\n\n')
async function mark(p: Page) {
  await area(p).evaluate((t: HTMLTextAreaElement) => {
    t.focus()
    t.setSelectionRange(456, 473, 'backward')
    t.scrollTop = 1042
  })
}
function position(p: Page) {
  return area(p).evaluate((t: HTMLTextAreaElement) => [
    t.selectionStart,
    t.selectionEnd,
    t.selectionDirection,
    t.scrollTop,
  ])
}
const expected = [456, 473, 'backward', 1042]
test('选区、编辑和预览独立滚动，原文和稿件往返与重启后保留位置，不抢焦点', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  await page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' }).first().selectText()
  await page.locator('.rd-popup').getByText('摘录', { exact: true }).click()
  await btn(page, '打开笔记').click()
  await area(page).fill(long)
  await mark(page)
  await page.locator('.nt-source .cite').click()
  await expect(number).toHaveValue('7')
  await btn(page, '返回笔记').click()
  await expect.poll(() => position(page)).toEqual(expected)
  await expect(area(page)).not.toBeFocused()
  await btn(page, '预览').click()
  const rendered = page.locator('.nt-preview')
  await rendered.evaluate((t) => {
    t.scrollTop = 614
  })
  await btn(page, '编辑').click()
  await expect.poll(() => position(page)).toEqual(expected)
  await saved(page)
  await page.reload()
  await expect.poll(() => position(page)).toEqual(expected)
  await expect(area(page)).not.toBeFocused()
  await btn(page, '预览').click()
  await expect.poll(() => rendered.evaluate((t) => t.scrollTop)).toBe(614)
  await btn(page, '编辑').click()
  await page.locator('.nt-editor').getByRole('button', { name: '用于文稿' }).click()
  await btn(page, '插入段落与引用').click()
  await page.locator('.manuscript .block-note').click()
  await expect.poll(() => position(page)).toEqual(expected)
  await page.getByLabel('搜索笔记').fill('长笔记')
  await expect(page.getByLabel('搜索笔记')).toBeFocused()
  await expect.poll(() => position(page)).toEqual(expected)
})

test('千条不同高度的笔记列表，切换不串选区，重启保留滚动和活动笔记', async ({ page }, info) => {
  await page.goto('/')
  await page.locator('#left .nav').filter({ hasText: '笔记' }).first().click()
  await btn(page, '新建笔记').click()
  await saved(page)
  await page.evaluate(
    (text) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('vell-local')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('state', 'readwrite')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
          const store = tx.objectStore('state')
          const read = store.get('workspace')
          read.onsuccess = () => {
            const record = read.result
            const w = JSON.parse(record.data) as Workspace
            const p = w.projects.find((p) => p.id === w.active)!
            p.notes = Array.from({ length: 1000 }, (_, i) => ({
              id: 'n' + i,
              modified: i + 1,
              text: i === 658 ? text : '# ' + (i % 4 ? '普通标题 ' + i : '同名标题') + '\n\n段落 ' + i,
            }))
            p.noteId = 'n0'
            store.put({ ...record, data: JSON.stringify(w) }, 'workspace')
          }
        }
      }),
    long,
  )
  await page.reload()
  const rows = page.locator('.nt-list .nt-item')
  await expect(rows).toHaveCount(1000)
  const start = Date.now()
  await rows.nth(658).click()
  await expect(area(page)).toHaveValue(long)
  const switchMs = Date.now() - start
  await mark(page)
  await rows.nth(659).click()
  await expect(area(page)).toHaveValue(/普通标题 659/)
  expect(await position(page)).not.toEqual(expected)
  await rows.nth(658).click()
  await expect.poll(() => position(page)).toEqual(expected)
  const list = page.locator('.nt-list')
  const offset = await list.evaluate((t) => t.scrollTop)
  expect(offset).toBeGreaterThan(10000)
  await saved(page)
  const before = Date.now()
  await page.reload()
  await expect.poll(() => position(page)).toEqual(expected)
  await expect(rows).toHaveCount(1000)
  await expect.poll(() => list.evaluate((t) => t.scrollTop)).toBe(offset)
  await expect(rows.nth(658)).toHaveAttribute('aria-current', 'true')
  const data = { switchMs, reopenMs: Date.now() - before, offset }
  await info.attach('笔记列表性能', { body: JSON.stringify(data), contentType: 'application/json' })
})
