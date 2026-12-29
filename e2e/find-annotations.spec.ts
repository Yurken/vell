import { expect, test, type Locator, type Page } from '@playwright/test'
import { project, question } from './assistantFixture'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const sheet = (page: Page, n: number) => page.locator('.rd-sheet[data-page="' + n + '"]')
const number = (page: Page) => page.locator('.rd-pagenum')
const bar = (page: Page) => page.locator('.rd-find')
const input = (page: Page) => bar(page).getByRole('searchbox')
const editor = (page: Page) => page.getByRole('dialog', { name: '框选标注' })
const editHit = (page: Page) => button(bar(page), '编辑命中标注')

async function jump(page: Page, n: number) {
  await number(page).fill(String(n))
  await number(page).press('Enter')
  await expect(number(page)).toHaveValue(String(n))
  await expect(sheet(page, n).locator('canvas')).toBeVisible()
}

async function recognize(page: Page, y: number, text: string) {
  await button(page, '框选').click()
  const area = await sheet(page, 8).locator('.rd-draw').boundingBox()
  if (!area) throw Error('右页未加载')
  await page.mouse.move(area.x + area.width * 0.2, area.y + area.height * y)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.6, area.y + area.height * (y + 0.07), { steps: 4 })
  await page.mouse.up()
  const box = editor(page)
  await button(box, '本机识字').click()
  const result = box.getByLabel('识别结果')
  await expect(result).toHaveValue('未校正的转录')
  await result.fill(text)
  await button(box, '保存标注').click()
  await expect(box).toHaveCount(0)
}

async function expectFrame(page: Page, y: number) {
  const mark = sheet(page, 8).locator('.rd-marks span')
  await expect(mark).toHaveCount(1)
  await expect(mark).toBeInViewport()
  await expect
    .poll(() =>
      mark.evaluate((el) => {
        const bounds = el.parentElement!.getBoundingClientRect()
        return (el.getBoundingClientRect().top - bounds.top) / bounds.height
      }),
    )
    .toBeCloseTo(y, 2)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles('docs/vell-research-plan.pdf')
  await jump(page, 7)
})

test('双页查找同页两处人工校正，定位到框，修改或删除立刻刷新命中', async ({ page }) => {
  await button(page, '双页阅读').click()
  await expect(sheet(page, 8).locator('canvas')).toBeVisible()
  await button(page, '标注工具').click()
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string) => {
          if (name !== 'recognize_text') throw Error('不应调用 ' + name)
          return '未校正的转录'
        },
      },
    })
  })
  await recognize(page, 0.18, '剂量校勘 · 3 μg')
  await recognize(page, 0.39, '剂量校勘 · 8 μg')
  const stored = await project(page)
  expect(stored.papers[0].annotations?.map((a) => a.source)).toEqual([
    { paperId: stored.papers[0].id, page: 8, rect: expect.any(Object), quote: '' },
    { paperId: stored.papers[0].id, page: 8, rect: expect.any(Object), quote: '' },
  ])
  await page.reload()
  await jump(page, 3)
  await page.keyboard.press('Control+f')
  const status = bar(page).getByRole('status')
  await input(page).fill('剂量校勘')
  await expect(status).toHaveText('1 / 2')
  await expect(number(page)).toHaveValue('8')
  await expect(editHit(page)).toContainText('3 μg')
  await expectFrame(page, 0.18)
  await input(page).press('Enter')
  await expect(editHit(page)).toContainText('8 μg')
  await expectFrame(page, 0.39)
  await input(page).press('Shift+Enter')
  await expectFrame(page, 0.18)
  await button(bar(page), '下一处').click()
  await editHit(page).click()
  const box = editor(page)
  const note = box.getByLabel('备注', { exact: true })
  await expect(note).toHaveValue('剂量校勘 · 8 μg')
  await note.fill('修订剂量 · 6 μg')
  await button(box, '保存标注').click()
  await expect(status).toHaveText('1 / 1')
  await expectFrame(page, 0.18)
  await editHit(page).click()
  await expect(note).toHaveValue('剂量校勘 · 3 μg')
  await button(box, '删除标注').click()
  await expect(status).toHaveText('无匹配')
  await expect(page.locator('.rd-marks span')).toHaveCount(0)
  await expect(button(bar(page), '下一处')).toBeDisabled()
  await input(page).fill('修订剂量')
  await expectFrame(page, 0.39)
  await expect(question(page)).toHaveValue('')
  expect((await project(page)).messages).toHaveLength(0)
})

test('原句高亮不重复计数，命中批注只标出原句位置，关闭恢复此前定位', async ({ page }) => {
  const original = '按需询问时间范围或筛选标准，'
  const words = sheet(page, 7).locator('.rd-text span').filter({ hasText: original })
  await button(page, '标注工具').click()
  await words.selectText()
  await button(page, '下划线').click()
  await sheet(page, 7).locator('.rd-annotation button').click()
  const box = page.getByRole('dialog', { name: '文字标注' })
  await box.getByLabel('备注', { exact: true }).fill('跨平台校勘')
  await button(box, '保存标注').click()
  await button(page, '阅读备注').click()
  await page.locator('.rd-remark-anchor').filter({ hasText: '跨平台校勘' }).click()
  const mark = sheet(page, 7).locator('.rd-marks span').first()
  await expect(mark).toBeInViewport()
  const position = () => mark.evaluate((el) => (el as HTMLElement).style.top)
  const before = await position()
  await page.keyboard.press('Meta+f')
  await input(page).fill(original)
  await expect(bar(page).getByRole('status')).toHaveText('1 / 1')
  await expect(editHit(page)).toHaveCount(0)
  await input(page).fill('跨平台校勘')
  await expect(editHit(page)).toBeVisible()
  await expect.poll(position).toBe(before)
  await input(page).fill('仅有摘要，待核对')
  await expect(editHit(page)).toHaveCount(0)
  await expect.poll(position).not.toBe(before)
  await input(page).press('Escape')
  await expect(bar(page)).toHaveCount(0)
  await expect.poll(position).toBe(before)
})
