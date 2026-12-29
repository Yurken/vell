import { expect, test, type Page, type Locator } from '@playwright/test'
import { expectNote } from './noteEditor'
import type { Project, Workspace } from '../src/shared/model'
const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const compare = (p: Page) => dialog(p, '研读对照')
const preview = (p: Page) => dialog(p, '研读文献')
const number = (p: Page) => p.locator('.rd-pagenum')
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
const wrong = '【第 8 页】\n八的译文\n【第 7 页】\n七的译文'
const correct = '【第 7 页】\n保留范围\n【第 8 页】\n核对参数'
const saved = (page: Page) => expect(page.locator('#left .save-state')).toHaveText('已保存到本机')

// Seed only the assistant outputs. PDF import, viewing and downstream edits
// use the same app paths as a saved chat response, without a model or network.
async function workspace(page: Page, seed = false) {
  await saved(page)
  return page.evaluate(
    ({ seed, wrong, correct }) =>
      new Promise<Project>((resolve, reject) => {
        const open = indexedDB.open('vell-local')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('state', seed ? 'readwrite' : 'readonly')
          const store = tx.objectStore('state')
          const get = store.get('workspace')
          tx.onabort = () => reject(tx.error)
          get.onsuccess = () => {
            const state = JSON.parse(get.result.data) as Workspace
            const project = state.projects.find((p) => p.id === state.active)!
            const paper = project.papers[0]
            if (seed) {
              const common = {
                paperId: paper.id,
                task: '翻译' as const,
                language: '英语',
                start: 7,
                count: 2,
                model: '本机测试',
              }
              paper.studies = [
                { ...common, id: 'correct', text: correct, created: 300 },
                { ...common, id: 'wrong', text: wrong, language: '日语', created: 200 },
                {
                  paperId: paper.id,
                  id: 'single',
                  task: '精读',
                  start: 9,
                  count: 1,
                  text: '末页结论',
                  created: 100,
                },
              ]
              store.put({ revision: get.result.revision + 1, data: JSON.stringify(state) }, 'workspace')
            }
            tx.oncomplete = () => {
              db.close()
              resolve(project)
            }
          }
        }
      }),
    { seed, wrong, correct },
  )
}
async function view(p: Page, title = '英语') {
  await button(p, '研读文献').click()
  await preview(p)
    .getByRole('button', { name: /已保留/ })
    .click()
  await dialog(p, '研读记录')
    .getByRole('button', { name: new RegExp(title) })
    .click()
  await expect(compare(p)).toBeVisible()
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await number(page).fill('3')
  await number(page).press('Enter')
  await expect(page.locator('.rd-sheet[data-page="3"] canvas')).toBeVisible()
  await button(page, '放大').click()
  await expect(page.locator('.rd-scale')).toHaveText('110%')
  await workspace(page, true)
  await page.reload()
  await expect(number(page)).toHaveValue('3')
})

test('逐页使用实际原文和译文，对照页内独立缩放，继续同语言只准备余下页面', async ({ page }) => {
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          sessionStorage.setItem('test-copied', text)
        },
      },
    }),
  )
  await view(page)
  const d = compare(page)
  const original = d.locator('.rd-study-pdf')
  const article = d.locator('.rd-study-body')
  await expect(original.locator('canvas')).toBeVisible()
  await expect(original).toContainText('按需询问时间范围或筛选标准')
  await expect(article).toHaveText('保留范围')
  expect((await original.boundingBox())!.x).toBeLessThan((await article.boundingBox())!.x)
  await button(d, '放大原文').click()
  await button(d, '下一来源页').click()
  await expect(d.getByLabel('查看来源页')).toHaveValue('8')
  await expect(original).toContainText('为什么选这个参数')
  await expect(article).toHaveText('核对参数')
  await button(d, '复制').click()
  await expect(d.getByRole('status')).toHaveText('已复制')
  expect(await page.evaluate(() => sessionStorage.getItem('test-copied'))).toBe('核对参数')
  await button(d, '继续研读').click()
  const next = preview(page)
  await expect(next.getByLabel('目标语言')).toHaveValue('英语')
  await expect(next.getByLabel('起始页')).toHaveValue('9')
  await expect(next.getByLabel('页数')).toHaveValue('1')
  await expect(next.locator('details')).toHaveCount(1)
  await button(next, '交给 Vell').click()
  await expect(page.locator('#question')).toHaveValue(/翻译为英语/)
  await expect(page.locator('.assistant-files .selected-quote')).toContainText('第 9 页')
  await expect(page.locator('.exchange')).toHaveCount(0)
  await expect(number(page)).toHaveValue('3')
  await expect(page.locator('.rd-scale')).toHaveText('110%')
})

test('错序保留整段，必须手动指定对应页，删除需确认且不删除已存笔记', async ({ page }) => {
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 650, height: 720 })
  await view(page, '日语')
  const d = compare(page)
  await expect(d.locator('.rd-study-body')).toHaveText(wrong)
  await expect(button(d, '存为笔记')).toBeDisabled()
  await button(d, '原文').click()
  await button(d, '下一来源页').click()
  await expect(d.locator('.rd-study-pdf')).toContainText('为什么选这个参数')
  await button(d, '译文').click()
  await expect(d.locator('.rd-study-body')).toHaveText(wrong)
  await expect(button(d, '用于文稿')).toBeDisabled()
  await d.getByLabel('对应页', { exact: true }).selectOption('8')
  expect(await d.locator('.modal').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await button(d, '存为笔记').click()
  await expect(d).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  const p = await workspace(page)
  expect(p.notes[0]).toMatchObject({ text: wrong, source: { page: 8, quote: '' } })
  await view(page, '日语')
  await button(d, '删除研读记录').click()
  const confirm = dialog(page, '删除研读记录？')
  await button(confirm, '取消').click()
  await expect(d.locator('.rd-study-body')).toHaveText(wrong)
  await button(d, '删除研读记录').click()
  await button(confirm, '确认删除').click()
  await expect(dialog(page, '研读记录')).not.toContainText('日语')
  await page.keyboard.press('Escape')
  await saved(page)
  await page.reload()
  await button(page, '研读文献').click()
  await expect(button(preview(page), '已保留 · 2')).toBeVisible()
  await page.keyboard.press('Escape')
  await nav(page, '笔记')
  await expectNote(page, wrong)
  await expect(page.locator('.nt-source .cite')).toContainText('第 8 页')
})

test('只将选定译文与页码交给文稿，搜索可直达研读记录，末页不产生下一批', async ({ page }) => {
  await view(page)
  const d = compare(page)
  await d.getByLabel('查看来源页').selectOption('8')
  await button(d, '用于文稿').click()
  const insert = dialog(page, '用于文稿')
  await expect(insert.getByLabel('段落预览')).toHaveValue('核对参数')
  await expect(insert.locator('.quote')).toContainText('页码引用')
  await button(insert, '插入段落与引用').click()
  await expect(page.locator('.paragraph .cite')).toContainText('第 8 页')
  const p = await workspace(page)
  expect(p.drafts[0].blocks[0].source).toEqual({ paperId: p.papers[0].id, page: 8, quote: '' })
  await findStudy(page, '末页结论')
  await expect(d.locator('.rd-study-body')).toHaveText('末页结论')
  await expect(button(d, '继续研读')).toHaveCount(0)
  await button(d, '关闭').click()
  await expect(number(page)).toHaveValue('3')
})

async function findStudy(page: Page, text: string) {
  await page.keyboard.press('Control+k')
  const search = dialog(page, '搜索项目')
  await search.getByRole('searchbox').fill(text)
  await search.locator('.list-row').filter({ hasText: text }).click()
}

test('分屏从检索打开对照，保留分屏与独立阅读的位置', async ({ page }) => {
  await button(page, '分屏写作').click()
  const split = page.locator('.split-paper .rd-pagenum')
  await split.fill('4')
  await split.press('Enter')
  await expect(page.locator('.split-paper .rd-sheet[data-page="4"] canvas')).toBeVisible()
  await findStudy(page, '保留范围')
  await expect(compare(page).locator('.rd-study-body')).toHaveText('保留范围')
  await button(compare(page), '下一来源页').click()
  await expect(compare(page).locator('.rd-study-body')).toHaveText('核对参数')
  await button(compare(page), '关闭').click()
  await expect(split).toHaveValue('4')
  await page.locator('#left [data-kind="pdf"]').first().click()
  await expect(number(page)).toHaveValue('3')
})

test('原件不可读时能打开只读记录，关闭后回访不重放定位请求', async ({ page }) => {
  const paperId = (await workspace(page)).papers[0].id
  await page.evaluate(
    (id) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('vell-local')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('papers', 'readwrite')
          tx.objectStore('papers').delete(id)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
      }),
    paperId,
  )
  await page.reload()
  await expect(page.getByText(/文献暂时无法读取/)).toBeVisible()
  await button(page, '研读记录').click()
  const shelf = dialog(page, '研读记录')
  await shelf.getByRole('button', { name: /日语/ }).click()
  await expect(shelf.locator('article')).toHaveText(wrong)
  await button(shelf, '关闭').click()
  await nav(page, '笔记')
  await findStudy(page, '保留范围')
  await expect(shelf.locator('article')).toHaveText(correct)
  await expect(shelf).toContainText('第 7–8 页')
  await expect(shelf).toContainText('原文不可用')
  await expect(button(shelf, '用于文稿')).toHaveCount(0)
  await expect(button(shelf, '继续研读')).toHaveCount(0)
  await button(shelf, '关闭').click()
  await nav(page, '笔记')
  await page.locator('#left [data-kind="pdf"]').first().click()
  await expect(button(page, '研读记录')).toBeVisible()
  await expect(shelf).toHaveCount(0)
})
