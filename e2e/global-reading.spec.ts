import { expect, test, type Page, type Locator } from '@playwright/test'
import type { Workspace } from '../src/shared/model'
const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const check = (p: Locator, name: string) => p.getByRole('checkbox', { name, exact: true })
const dialog = (p: Page) => p.getByRole('dialog', { name: '带入阅读记录' })
const global = (p: Page) => p.getByRole('dialog', { name: '全部项目的文献' })
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
const quote = '按需询问时间范围或筛选标准，'
const remark = '核对实验条件'
const study = '手工保留的精读结论'
const first = '主项目题名'
const second = '副本中的题名'
const destination = '新的课题'
const sourceName = '阅读资料'
const pageNo = (p: Page) => p.getByLabel('页码', { exact: true })

// Keep the imported PDF, real marks, body and anchor. Seed a saved model
// answer and a second project with a different title for that same file.
async function workspace(page: Page, seed = false) {
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  return page.evaluate(
    ({ seed, first, second, study, sourceName }) =>
      new Promise<Workspace>((resolve, reject) => {
        const req = indexedDB.open('vell-local')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('state', seed ? 'readwrite' : 'readonly')
          const store = tx.objectStore('state')
          const get = store.get('workspace')
          tx.onabort = () => reject(tx.error)
          get.onsuccess = () => {
            const state = JSON.parse(get.result.data) as Workspace
            if (seed) {
              const source = state.projects.find((p) => p.id === state.active)!
              source.name = sourceName
              const f = source.papers[0]
              f.title = first
              f.authors = 'A. Huang'
              f.screening = { status: 'excluded', reason: '保密筛选记录' }
              f.studies = [
                {
                  id: 'private-chat-id',
                  paperId: f.id,
                  created: 100,
                  task: '精读',
                  start: 7,
                  count: 1,
                  text: study,
                  model: '保密模型配置',
                },
              ]
              const copy = structuredClone(source)
              copy.id = crypto.randomUUID()
              copy.name = '平行项目'
              copy.papers[0].title = second
              copy.papers[0].authors = 'T. Wang'
              copy.papers[0].page = 5
              delete copy.papers[0].studies
              copy.papers[0].annotations![0].note = '副本标注'
              copy.notes = []
              state.projects.push(copy)
              store.put({ revision: get.result.revision + 1, data: JSON.stringify(state) }, 'workspace')
            }
            tx.oncomplete = () => {
              db.close()
              resolve(state)
            }
          }
        }
      }),
    { seed, first, second, study, sourceName },
  )
}
async function show(page: Page) {
  await nav(page, '文献库')
  await button(page, '全库文献').click()
  await expect(global(page)).toBeVisible()
}
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await pageNo(page).fill('7')
  await pageNo(page).press('Enter')
  const words = page.locator('.rd-text span').filter({ hasText: quote }).first()
  await words.selectText()
  await button(page, '下划线').click()
  await page.locator('.rd-annotation button').click()
  await page.getByLabel('备注', { exact: true }).fill(remark)
  await button(page, '保存标注').click()
  await words.selectText()
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await expect(page.locator('#left .nav').filter({ hasText: '笔记' }).locator('.count')).toHaveText('1')
  await workspace(page, true)
  await page.reload()
  await page.locator('.proj').click()
  await page.getByLabel('项目名称').fill(destination)
  await page.getByRole('dialog').getByText('新建项目').click()
  await show(page)
})

test('同哈希题名按项目归属，切换来源清空选择，取消不写，逐条带入后回到真实选区', async ({ page }) => {
  const list = global(page),
    d = dialog(page)
  await expect(list.locator('.list-row')).toHaveCount(1)
  await expect(list).toContainText(first)
  await expect(list).toContainText(second)
  await list.getByLabel('搜索全部文献').fill('WANG')
  await expect(list).not.toContainText(first)
  await expect(list).toContainText('T. Wang · 平行项目')
  await button(list, '带入阅读记录').click()
  await expect(d).toContainText('副本标注')
  await expect(d).not.toContainText(study)
  await check(d, '全选可带入记录').check()
  await expect(d).toContainText('已选 2 / 2')
  await d.getByLabel('来源项目').selectOption({ label: sourceName })
  await expect(d).toContainText('已选 0 / 4')
  await expect(d).toContainText(remark)
  await expect(d).toContainText(study)
  await expect(button(d, '加入文献并带入')).toBeDisabled()
  await check(d, '全选标注').check()
  await button(d, '取消').click()
  await expect(button(list, '加入当前项目')).toBeVisible()
  const initial = await workspace(page)
  expect(initial.projects.find((p) => p.id === initial.active)!.papers).toEqual([])
  await list.getByLabel('搜索全部文献').fill(first)
  await button(list, '带入阅读记录').click()
  await d.getByRole('checkbox', { name: new RegExp(remark) }).check()
  await check(d, '全选摘录笔记').check()
  await expect(d).toContainText('已选 2 / 4')
  await button(d, '加入文献并带入').click()
  await expect(d).toContainText('已带入 2 条记录')
  await d.getByRole('button', { name: new RegExp(remark) }).click()
  await expect(pageNo(page)).toHaveValue('7')
  await expect(page.locator('.rd-marks span').first()).toBeVisible()
  await expect(page.locator('.rd-annotation button')).toHaveAttribute('title', remark)
  const after = await workspace(page)
  const p = after.projects.find((p) => p.id === after.active)!
  expect(p.papers[0]).toMatchObject({ title: first, page: 1 })
  expect(p.papers[0].screening).toBeUndefined()
  expect(p.papers[0].studies).toBeUndefined()
  expect(p.notes).toHaveLength(1)
  const source = after.projects.find((p) => p.name === sourceName)!
  expect(p.notes[0].id).not.toBe(source.notes[0].id)
  expect(p.notes[0].source).toEqual(source.notes[0].source)
  expect(source).toEqual(initial.projects.find((p) => p.name === sourceName))
})

test('全部带入后重启不重复，其他项目的同一处标注与阅读进度不覆盖本地记录', async ({ page }) => {
  const list = global(page),
    d = dialog(page)
  await button(list, '带入阅读记录').click()
  await check(d, '全选可带入记录').check()
  await expect(d).toContainText('已选 4 / 4')
  await page.setViewportSize({ width: 840, height: 620 })
  expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(2)
  await d.screenshot({ path: test.info().outputPath('review.png') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await button(d, '加入文献并带入').click()
  await d.getByRole('button', { name: /阅读进度/ }).click()
  await expect(pageNo(page)).toHaveValue('7')
  await workspace(page)
  await page.reload()
  await expect(pageNo(page)).toHaveValue('7')
  await button(page, '研读文献').click()
  await page.getByRole('button', { name: /已保留/ }).click()
  await page.getByRole('dialog', { name: '研读记录' }).getByRole('button', { name: /精读/ }).click()
  await expect(page.locator('.rd-study-body')).toContainText(study)
  await page.keyboard.press('Escape')
  await show(page)
  await button(list, '带入阅读记录').click()
  await expect(d).toContainText('没有可新增的记录')
  await expect(button(d, '带入所选')).toBeDisabled()
  await d.getByLabel('来源项目').selectOption({ label: '平行项目' })
  await expect(d).toContainText('此处已有标注')
  await expect(d).toContainText('保留当前进度')
  await button(d, '查看第 5 页').click()
  await expect(pageNo(page)).toHaveValue('5')
  const state = await workspace(page)
  const target = state.projects.find((p) => p.id === state.active)!
  expect(target.papers[0].page).toBe(7)
  expect(target.papers[0].annotations).toHaveLength(1)
  expect(target.papers[0].annotations![0].note).toBe(remark)
  expect(target.papers[0].studies).toHaveLength(1)
  expect(target.messages).toHaveLength(0)
  expect(JSON.stringify(target)).not.toMatch(/private-chat-id|保密|副本标注/)
})
