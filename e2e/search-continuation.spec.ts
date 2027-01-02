import { test, expect, type Locator, type Page } from '@playwright/test'
import { fillNote } from './noteEditor'

const modal = (p: Page) => p.getByRole('dialog', { name: '搜索项目' })
const button = (root: Locator | Page, name: string) => root.getByRole('button', { name, exact: true })
const query = (p: Page) => modal(p).getByRole('searchbox')
const row = (p: Page, q: string) => modal(p).locator('.search-entry').filter({ hasText: q }).first()
const action = (p: Page, name: string) => button(modal(p), name).click()
async function search(p: Page, q?: string) {
  await p.locator('#shell').waitFor()
  await p.keyboard.press('Control+k')
  await expect(query(p)).toBeFocused()
  if (q) await query(p).fill(q)
}
async function files(p: Page) {
  await p.goto('/')
  await p.getByText(/打开示例文献/).click()
  await expect(p.locator('.rd-page canvas').first()).toBeVisible()
}
async function createNotes(p: Page, notes: string[]) {
  await p.goto('/')
  await p.locator('#left .nav').filter({ hasText: '笔记' }).first().click()
  for (const text of notes) {
    await button(p, '新建笔记').click()
    await fillNote(p, text)
  }
}

test('从 PDF 全文定位并分屏写作，重新打开恢复原件范围、原片段和已选材料，直接键入覆盖', async ({ page }) => {
  const q = '仅有摘要，待核对'
  await files(page)
  await search(page, q)
  await modal(page).getByLabel('检索范围').getByRole('button', { name: '文献', exact: true }).click()
  await modal(page).getByLabel('检索 PDF 全文').check()
  const filter = modal(page).getByLabel('全文范围')
  await filter.selectOption({ index: 1 })
  const id = await filter.inputValue()
  const found = row(page, '第 7 页')
  await button(found, '查看片段').click()
  await action(page, '加入本次资料')
  await found.locator('.list-row').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await expect(page.locator('.rd-marks span').first()).toBeInViewport()
  await search(page)
  await expect(query(page)).toHaveValue(q)
  await expect(filter).toHaveValue(id)
  await expect(
    modal(page).getByLabel('检索范围').getByRole('button', { name: '文献', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(found).toHaveAttribute('aria-current', 'location')
  await expect(found.locator('.search-fragment')).toContainText('仅有摘要')
  await expect(button(found, '移出本次资料')).toHaveAttribute('aria-pressed', 'true')
  await button(found, '分屏写作').click()
  await expect(page.locator('.split-paper .rd-pagenum')).toHaveValue('7')
  await expect(page.locator('.split-paper .rd-marks span').first()).toBeInViewport()
  await expect(page.locator('.manuscript')).toBeVisible()
  await search(page)
  await expect(modal(page)).toContainText('已选 1 段资料')
  await page.keyboard.type('fresh')
  await expect(query(page)).toHaveValue('fresh')
  await expect(modal(page)).toContainText('已选 1 段资料')
  await action(page, '清空搜索')
  await expect(query(page)).toHaveValue('')
  await expect(
    modal(page).getByLabel('检索范围').getByRole('button', { name: '全部资料', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(modal(page).getByLabel('检索 PDF 全文')).not.toBeChecked()
  await expect(modal(page)).not.toContainText('已选')
  await query(page).fill('不保留')
  await page.keyboard.press('Escape')
  await search(page)
  await expect(query(page)).toHaveValue('')
})

test('搜索按项目隔离，剔除已改写的勾选项并保持其他材料，刷新不保存会话', async ({ page }) => {
  await createNotes(page, ['来源甲', '来源乙'])
  await search(page)
  for (const text of ['来源甲', '来源乙']) {
    await query(page).fill(text)
    await action(page, '查看片段')
    await action(page, '加入本次资料')
  }
  await row(page, '来源乙').locator('.list-row').click()
  await fillNote(page, '来源乙已修订')
  const open = page.locator('#left .proj')
  await open.click()
  await page.getByLabel('项目名称').fill('项目二')
  await button(page.getByRole('dialog'), '新建项目').click()
  await search(page)
  await expect(query(page)).toHaveValue('')
  await expect(modal(page)).not.toContainText('已选')
  await page.keyboard.press('Escape')
  await open.click()
  await button(page, '我的研究').click()
  await search(page)
  await expect(query(page)).toHaveValue('来源乙')
  await expect(modal(page)).toContainText('1 段资料已变更或移除')
  await expect(modal(page)).toContainText('已选 1 段资料')
  await expect(modal(page).locator('.search-fragment')).toHaveCount(0)
  await expect(row(page, '来源乙已修订')).not.toHaveAttribute('aria-current', 'location')
  await query(page).fill('来源甲')
  await action(page, '查看片段')
  await expect(button(modal(page), '移出本次资料')).toBeVisible()
  await row(page, '来源甲').locator('.list-row').click()
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await search(page)
  await expect(query(page)).toHaveValue('')
  await expect(modal(page)).not.toContainText('已选')
})

test('已授权的本机语义排序只在显式执行时请求，恢复后可继续选择', async ({ page }) => {
  await createNotes(page, ['测量精度提高', '速度有变化'])
  let requests = 0
  await page.exposeFunction('recordVectorCall', () => {
    requests++
  })
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (command: string, args: { input: string[] }) => {
          if (command !== 'local_embeddings') throw Error(command)
          await (
            window as Window & typeof globalThis & { recordVectorCall: () => Promise<void> }
          ).recordVectorCall()
          return args.input.map((t) => (t.includes('速度') ? [0, 1] : [1, 0]))
        },
      },
    })
  })
  await search(page, '准确率')
  await action(page, '混合检索')
  await modal(page).getByLabel('检索范围').getByRole('button', { name: '笔记', exact: true }).click()
  await modal(page).getByLabel('本机向量模型').fill('offline-test')
  expect(requests).toBe(0)
  await action(page, '运行混合检索')
  await action(page, '查看片段')
  await action(page, '加入本次资料')
  const item = row(page, '测量精度提高')
  await item.locator('.list-row').click()
  expect(requests).toBe(2)
  await search(page)
  await expect(modal(page)).toContainText('已恢复上次排序')
  await expect(item.locator('.search-fragment')).toContainText('测量精度提高')
  await expect(modal(page)).toContainText('已选 1 段资料')
  await expect(button(item, '移出本次资料')).toBeVisible()
  expect(requests).toBe(2)
})

test('文献结果使用原阅读页，标注和已绑定笔记则分屏定位到原选区', async ({ page }) => {
  await files(page)
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  await page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' }).first().selectText()
  await button(page.locator('.rd-selection'), '备注').click()
  const edit = page.getByRole('dialog', { name: '文字标注' })
  await edit.getByLabel('备注', { exact: true }).fill('检索窗口声明')
  await button(edit, '存为笔记').click()
  await expect(page.locator('.rd-annotation button')).toBeVisible()
  await number.fill('3')
  await number.press('Enter')
  await expect(number).toHaveValue('3')
  await search(page, 'vell')
  await button(modal(page).locator('.search-entry').first(), '分屏写作').click()
  const split = page.locator('.split-paper')
  await expect(split.locator('.rd-pagenum')).toHaveValue('3')
  await search(page, '检索窗口声明')
  await button(row(page, '标注'), '分屏写作').click()
  await expect(split.locator('.rd-pagenum')).toHaveValue('7')
  await expect(split.locator('.rd-marks span').first()).toBeInViewport()
  await search(page)
  await expect(query(page)).toHaveValue('检索窗口声明')
  await button(row(page, '笔记'), '查看片段').click()
  await action(page, '加入本次资料')
  await button(row(page, '笔记'), '分屏写作').click()
  await expect(split.locator('.rd-pagenum')).toHaveValue('7')
  await search(page)
  await expect(modal(page)).toContainText('已选 1 段资料')
  await expect(row(page, '笔记')).toHaveAttribute('aria-current', 'location')
})

test('长列表恢复已展开结果与滚动，点击关闭后搜索归零', async ({ page }) => {
  await createNotes(
    page,
    Array.from({ length: 18 }, (_, i) => '共同前缀 ' + i),
  )
  await search(page, '共同前缀')
  const last = modal(page).locator('.search-entry').last()
  const list = modal(page).locator('.search-results')
  await button(last, '查看片段').click()
  await button(last, '加入本次资料').click()
  const top = await list.evaluate((el) => el.scrollTop)
  expect(top).toBeGreaterThan(0)
  await last.locator('.list-row').click()
  await search(page)
  await expect(last).toHaveAttribute('aria-current', 'location')
  await expect(last.locator('.search-fragment')).toBeInViewport()
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeCloseTo(top, 0)
  await action(page, '关闭')
  await search(page)
  await expect(query(page)).toHaveValue('')
  await expect(modal(page)).not.toContainText('已选')
})
