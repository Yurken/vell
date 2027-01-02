import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Source } from '../src/shared/model'
import { calls, project, question, reads, send, setup } from './assistantFixture'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const search = (page: Page) => dialog(page, '搜索项目')
const entries = (page: Page) => search(page).locator('.search-entry')
const excerpts = ['校准读数为 31 μm', '校准读数为 47 μm']

async function find(page: Page, text: string) {
  await page.keyboard.press('Control+k')
  await search(page).getByRole('searchbox').fill(text)
}

async function paper(page: Page) {
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
}

async function recognize(page: Page, left: number, text: string) {
  await button(page, '框选').click()
  const sheet = await page.locator('.rd-sheet[aria-current=page] .rd-draw').boundingBox()
  if (!sheet) throw Error('页面未加载')
  await page.mouse.move(sheet.x + sheet.width * left, sheet.y + sheet.height * 0.17)
  await page.mouse.down()
  await page.mouse.move(sheet.x + sheet.width * (left + 0.21), sheet.y + sheet.height * 0.26, { steps: 8 })
  await page.mouse.up()
  const view = dialog(page, '框选标注')
  await button(view, '本机识字').click()
  const result = view.getByLabel('识别结果')
  await expect(result).toHaveValue('未经校正的识别结果')
  await result.fill(text)
  await button(view, '保存标注').click()
  await expect(view).toHaveCount(0)
}

// Compare the temporary search highlight with the exact saved region. Both
// permanent annotation outlines are visible on this page at the same time.
async function located(page: Page, source: Source) {
  const highlight = page.locator('.rd-marks span').first()
  await expect(highlight).toBeInViewport()
  await expect
    .poll(() =>
      highlight.evaluate((element, rect) => {
        const mark = element.getBoundingClientRect()
        const page = element.parentElement!.getBoundingClientRect()
        return Math.max(
          Math.abs((mark.left - page.left) / page.width - rect.x),
          Math.abs((mark.top - page.top) / page.height - rect.y),
          Math.abs(mark.width / page.width - rect.w),
          Math.abs(mark.height / page.height - rect.h),
        )
      }, source.rect!),
    )
    .toBeLessThan(0.003)
}

test('同页两个识字框分别定位，原图按需核对，校正文字入稿不伪造原句或附图', async ({ page }) => {
  await page.goto('/')
  await paper(page)
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(name: string) {
          if (name !== 'recognize_text') throw Error(name)
          return '未经校正的识别结果'
        },
      },
    })
  })
  await button(page, '标注工具').click()
  await recognize(page, 0.15, excerpts[0])
  await recognize(page, 0.55, excerpts[1])
  const marks = (await project(page)).papers[0].annotations!
  expect(marks.map((mark) => mark.note)).toEqual(excerpts)
  expect(marks[0].source.rect!.x).toBeLessThan(marks[1].source.rect!.x)
  await page.reload()
  await expect(page.locator('.rd-annotation .rd-area')).toHaveCount(2)
  const row = (n: number) =>
    entries(page)
      .filter({ hasText: '标注' })
      .filter({ hasText: '第 1 页 · #' + n })
  for (const [i, mark] of marks.entries()) {
    await find(page, '校准读数')
    await expect(entries(page).filter({ hasText: '标注' })).toHaveCount(2)
    await row(i + 1)
      .locator('.list-row')
      .click()
    await expect(search(page)).toHaveCount(0)
    await located(page, mark.source)
  }

  await find(page, '校准读数')
  const second = row(2)
  await button(second, '查看片段').click()
  await expect(second.locator('.search-fragment > p')).toHaveText(excerpts[1])
  const image = second.locator('.search-origin img')
  await expect(image).toHaveCount(0)
  await button(second, '核对原图').click()
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await button(second, '收起原图').click()
  await expect(image).toHaveCount(0)
  await button(second, '用于文稿').click()
  const insert = dialog(page, '用于文稿')
  await expect(insert.getByLabel('段落预览')).toHaveValue(excerpts[1])
  await expect(insert.getByLabel('附上框选图片')).not.toBeChecked()
  await button(insert, '插入段落与引用').click()
  await expect(page.getByLabel('段落正文')).toHaveValue(excerpts[1])
  const saved = await project(page)
  const block = saved.drafts[0].blocks[0]
  expect(block.source).toEqual(marks[1].source)
  expect(block.source?.quote).toBe('')
  expect(block.image).toBeUndefined()
  expect(block.figure).toBeFalsy()
  expect(saved.messages).toHaveLength(0)
  await page.locator('.paragraph .cite').click()
  await located(page, marks[1].source)
})

test('限定单篇并按关键词排序，勾选标注原句后按位置查阅，排除备注、图片和历史', async ({ page }) => {
  await setup(page, true)
  await paper(page)
  await send(page, '旧对话中的无关数据')
  await expect(page.getByText('合成回复 1', { exact: true })).toBeVisible()
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  const phrase = '按需询问时间范围或筛选标准'
  const remark = '私有备注，筛选标准需另行复核'
  await page.locator('.rd-text span').filter({ hasText: phrase }).first().selectText()
  await page.locator('.rd-selection').getByText('备注', { exact: true }).click()
  const view = dialog(page, '文字标注')
  await view.getByLabel('备注', { exact: true }).fill(remark)
  await button(view, '保存标注').click()
  const saved = (await project(page)).papers[0]
  const source = saved.annotations![0].source
  expect(source.quote).toContain(phrase)

  await find(page, '筛选标准')
  const box = search(page)
  await box.getByLabel('检索范围').getByRole('button', { name: '文献', exact: true }).click()
  await box.getByLabel('检索 PDF 全文').check()
  await box.getByLabel('全文范围').selectOption(saved.id)
  await expect(box).toContainText('已读取 1/1 篇')
  const original = entries(page).filter({ hasText: '标注原文' }).filter({ hasText: '第 7 页' })
  const notes = entries(page).filter({ hasText: '标注备注' }).filter({ hasText: '第 7 页' })
  await expect(original).toHaveCount(1)
  await expect(notes).toHaveCount(1)
  await button(box, '混合检索').click()
  await button(box, '关键词排序').click()
  await expect(original).toContainText('关键词')
  await button(original, '查看片段').click()
  await expect(original.locator('.search-fragment > p')).toHaveText(source.quote)
  await expect(original).not.toContainText(remark)
  await button(original, '加入本次资料').click()
  await expect(box).toContainText('已选 1 段资料')
  await button(box, '添加到任务').click()
  await expect(question(page)).toHaveValue('')
  await question(page).fill('复核选区')
  expect(await calls(page)).toHaveLength(1)
  await button(page, '本次资料').click()
  const preview = dialog(page, '本次资料')
  await expect(preview).toContainText(source.quote)
  await expect(preview).not.toContainText(remark)
  await expect(preview).toContainText('不附带历史会话')
  expect(await calls(page)).toHaveLength(1)
  await button(preview, '取消').click()
  await button(page, '执行任务').click()
  await expect(page.getByRole('dialog', { name: '发送预览' })).toHaveCount(0)
  await expect(page.getByText('合成回复 2', { exact: true })).toBeVisible()
  const requests = await calls(page)
  expect(requests).toHaveLength(2)
  const sent = requests[1]
  expect(sent.history).toEqual([])
  expect(sent.page).toBeUndefined()
  expect(sent.locationCount).toBe(1)
  expect(sent.prompt).not.toContain(source.quote)
  expect(JSON.parse(sent.prompt.split('\n').at(-1)!)).toEqual([
    { id: 'L1', title: saved.title, page: 7, start: source.start, end: source.end, selection: true },
  ])
  expect(await reads(page)).toMatchObject([{ id: 'L1', page: 7, text: source.quote }])
  expect(JSON.stringify(sent)).not.toMatch(
    /私有备注|旧对话中的无关数据|data:image|image_url|paperId|searchOrigin|%PDF/,
  )
  expect((await project(page)).messages.at(-1)?.source).toEqual(source)
})
