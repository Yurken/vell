import { expect, test, type Page } from '@playwright/test'
import { expectNote, fillNote, noteInput, notePosition, setNotePosition } from './noteEditor'
import type { Workspace } from '../src/shared/model'

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const saved = (p: Page) => expect(p.locator('.save-state')).toHaveText('已保存到本机')
const long =
  '# 长笔记\n' + Array.from({ length: 210 }, (_, i) => '第 ' + i + ' 行正文，记录内容。').join('\n\n')
const expected = { anchor: 473, head: 456, top: 1042 }

test('查看源码、版本、删除与新建同排，即时渲染和源码模式的底栏都贴住窗口底边', async ({ page }) => {
  await page.goto('/')
  await page.locator('#left').getByRole('button', { name: /^笔记/ }).click()
  const root = page.locator('.nt-root')
  const actions = root.getByRole('group', { name: '笔记操作' })
  const tool = (name: string) => actions.getByRole('button', { name, exact: true })
  await tool('新建笔记').click()
  const text = '# 研究设计\n样本来源'
  await fillNote(page, text)
  const heading = root.locator('.nt-live .nt-h1')
  await expect(heading).toHaveText('研究设计')
  const checkLayout = async () => {
    await expect(root.getByRole('button', { name: /^(编辑|预览)$/ })).toHaveCount(0)
    const centers: number[] = []
    for (const name of ['查看源码', '笔记版本', '删除笔记', '新建笔记']) {
      await expect(tool(name)).toBeInViewport({ ratio: 1 })
      const box = (await tool(name).boundingBox())!
      centers.push(box.y + box.height / 2)
    }
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1)
    const footer = root.locator('.nt-bottom')
    await expect(footer).toBeInViewport({ ratio: 1 })
    const gap = await footer.evaluate((el) => innerHeight - el.getBoundingClientRect().bottom)
    expect(Math.abs(gap)).toBeLessThanOrEqual(1)
  }
  await checkLayout()
  await page.locator('#left').getByRole('button', { name: '暗色', exact: true }).click()
  await page.setViewportSize({ width: 620, height: 500 })
  await tool('查看源码').press('Enter')
  await expect(heading).toHaveCount(0)
  await expect(noteInput(page).locator('.cm-line').first()).toHaveText('# 研究设计')
  await expectNote(page, text)
  await checkLayout()
  await tool('查看源码').press('Enter')
  await expect(noteInput(page)).toBeFocused()
  await expect(heading).toHaveText('研究设计')
  await expectNote(page, text)
  await checkLayout()
})

test('切换源码保留反向选区和滚动位置，原文往返与重启不抢焦点', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  await page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' }).first().selectText()
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await btn(page, '打开笔记').click()
  await fillNote(page, long)
  await setNotePosition(page, expected)
  await page.locator('.nt-source .cite').click()
  await expect(number).toHaveValue('7')
  await btn(page, '返回笔记').click()
  await expect.poll(() => notePosition(page)).toEqual(expected)
  await expect(noteInput(page)).not.toBeFocused()
  const source = btn(page, '查看源码')
  await expect(source).toHaveAttribute('aria-pressed', 'false')
  await source.click()
  await expect(source).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => notePosition(page)).toEqual(expected)
  await source.click()
  await expect(source).toHaveAttribute('aria-pressed', 'false')
  await expect(noteInput(page)).toBeFocused()
  await expect.poll(() => notePosition(page)).toEqual(expected)
  await saved(page)
  await page.reload()
  await expect.poll(() => notePosition(page)).toEqual(expected)
  await expect(noteInput(page)).not.toBeFocused()
  await page.locator('.nt-editor').getByRole('button', { name: '用于文稿' }).click()
  await btn(page, '插入段落与引用').click()
  await page.locator('.manuscript .block-note').click()
  await expect.poll(() => notePosition(page)).toEqual(expected)
  await btn(page, '搜索笔记').click()
  const search = page.getByRole('searchbox', { name: '搜索笔记' })
  await search.fill('长笔记')
  await expect(search).toBeFocused()
  await expect.poll(() => notePosition(page)).toEqual(expected)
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
  await expectNote(page, long)
  const switchMs = Date.now() - start
  await setNotePosition(page, expected)
  await rows.nth(659).click()
  await expectNote(page, /普通标题 659/)
  expect(await notePosition(page)).not.toEqual(expected)
  await rows.nth(658).click()
  await expect.poll(() => notePosition(page)).toEqual(expected)
  const list = page.locator('.nt-list')
  const offset = await list.evaluate((t) => t.scrollTop)
  expect(offset).toBeGreaterThan(10000)
  await saved(page)
  const before = Date.now()
  await page.reload()
  await expect.poll(() => notePosition(page)).toEqual(expected)
  await expect(rows).toHaveCount(1000)
  await expect.poll(() => list.evaluate((t) => t.scrollTop)).toBe(offset)
  await expect(rows.nth(658)).toHaveAttribute('aria-current', 'true')
  const data = { switchMs, reopenMs: Date.now() - before, offset }
  await info.attach('笔记列表性能', { body: JSON.stringify(data), contentType: 'application/json' })
})
