import { expect, test, type Page } from '@playwright/test'
import { expectNote, fillNote } from './noteEditor'
import { resolve } from 'node:path'
import { setup, calls, reads } from './assistantFixture'
import { openComparison } from './openComparison'

const pdf = resolve('docs/vell-research-plan.pdf')
const quote = '按需询问时间范围或筛选标准，'
const reader = (page: Page) => page.getByLabel('PDF 阅读器')
const number = (page: Page) => reader(page).getByLabel('页码', { exact: true })
const sidebar = (page: Page) => page.locator('#left')
const mark = (page: Page) => page.locator('.rd-marks span').first()

async function openPdf(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(pdf)
  await expect(reader(page).locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await expect(number(page)).toHaveValue('1')
}

async function selectQuote(page: Page) {
  const words = reader(page).locator('.rd-text span').filter({ hasText: quote })
  await expect(words).toBeVisible()
  await words.selectText()
  await expect(page.locator('.rd-selection')).toBeVisible()
}

async function jumpToSeven(page: Page) {
  await number(page).fill('7')
  await number(page).press('Enter')
  await expect(number(page)).toHaveValue('7')
  await expect(reader(page).locator('.rd-sheet[aria-current=page] .rd-text')).toContainText(quote)
}

test('阅读器渲染失败时保留分屏文稿和导航，重试只重开文献', async ({ page }) => {
  await openPdf(page)
  await jumpToSeven(page)
  await page.evaluate(() => {
    const observe = ResizeObserver.prototype.observe
    ResizeObserver.prototype.observe = function (target, options) {
      if (target.matches('.split-paper .rd-pane')) {
        ResizeObserver.prototype.observe = observe
        throw Error('模拟阅读器挂载失败')
      }
      observe.call(this, target, options)
    }
  })
  await page.getByRole('button', { name: '分屏写作', exact: true }).click()
  const split = page.locator('.split-paper')
  await expect(split.getByRole('alert')).toContainText('暂时无法显示这篇文献')
  await expect(sidebar(page)).toBeVisible()
  const draft = page.getByLabel('段落正文')
  await draft.fill('重试阅读器时保留这段文字')
  const original = await draft.elementHandle()
  await split.getByRole('button', { name: '重新打开文献' }).click()
  await expect(split.locator('.rd-sheet[aria-current=page] .rd-text')).toContainText(quote)
  await expect(number(page)).toHaveValue('7')
  expect(await original?.evaluate((el) => el.isConnected)).toBe(true)
  await expect(draft).toHaveValue('重试阅读器时保留这段文字')
})

test('PDF 原句在摘录、引文和文稿往返后仍可定位和撤销', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openPdf(page)
  await jumpToSeven(page)
  await selectQuote(page)
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await expect(sidebar(page).locator('.nav').filter({ hasText: '笔记' }).locator('.count')).toHaveText('1')
  await selectQuote(page)
  await page.locator('.rd-selection').getByText('用于文稿').click()
  const dialog = page.getByRole('dialog', { name: '用于文稿' })
  await expect(dialog.locator('.quote')).toContainText(quote)
  const paragraph = '检索前应确认时间范围与筛选标准。'
  await dialog.getByLabel('段落预览').fill(paragraph)
  await dialog.getByRole('button', { name: '插入段落与引用' }).click()
  const cite = page.locator('.paragraph .cite')
  const text = page.locator('.paragraph textarea').last()
  await expect(cite).toContainText('第 7 页')
  await expect(text).toHaveValue(paragraph)
  await text.focus()
  await text.press('End')
  await text.press('ArrowLeft')
  const cursor = await text.evaluate((el: HTMLTextAreaElement) => el.selectionStart)
  await cite.click()
  await expect(number(page)).toHaveValue('7')
  await expect(mark(page)).toBeInViewport()
  await expect(cite).toHaveCount(0)
  await reader(page).getByRole('button', { name: /^返回/ }).click()
  await expect(text).toHaveValue(paragraph)
  await expect(text).toBeFocused()
  expect(await text.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(cursor)
  await expect(sidebar(page).locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(text).toHaveValue(paragraph)
  await expect(cite).toHaveAttribute('title', quote)
  await expect(page.locator('.tex')).toContainText('\\cite[p.~7]')
  await page.getByRole('button', { name: '撤销插入' }).click()
  await expect(cite).toHaveCount(0)
  await expect(page.locator('.paragraph')).toHaveCount(1)
  await sidebar(page).getByRole('button', { name: /^笔记/ }).click()
  await expectNote(page, quote)
  await page.locator('.nt-source .cite').click()
  await expect(number(page)).toHaveValue('7')
  await expect(mark(page)).toBeInViewport()
  expect(errors).toEqual([])
})

test('暗色主题下 PDF 保持白底，支持全文查找、跳页、缩放、窄屏和重启恢复', async ({ page }) => {
  await openPdf(page)
  const sheet = reader(page).locator('.rd-sheet[aria-current=page]')
  const expectWhitePage = async () => {
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(sheet.locator('canvas')).toHaveCSS('filter', 'none')
  }
  await expectWhitePage()
  await sidebar(page).getByRole('button', { name: '暗色' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expectWhitePage()
  await reader(page).getByRole('button', { name: '文献目录' }).click()
  await page
    .getByRole('dialog', { name: '文献目录' })
    .getByRole('button', { name: /研究过程在哪里中断/ })
    .click()
  await expect(number(page)).toHaveValue('3')
  await page.keyboard.press('Control+f')
  const query = reader(page).getByLabel('在文献中查找')
  await query.fill('仅有摘要，待核对')
  await expect(number(page)).toHaveValue('7')
  await expect(mark(page)).toBeInViewport()
  await query.press('Escape')
  await expect(query).toHaveCount(0)
  await page.keyboard.press('ArrowLeft')
  await expect(number(page)).toHaveValue('6')
  await page.keyboard.press('ArrowRight')
  await expect(number(page)).toHaveValue('7')
  await reader(page).getByRole('button', { name: '放大', exact: true }).click()
  await expect(reader(page).getByText('110%')).toBeVisible()
  await page.setViewportSize({ width: 900, height: 600 })
  await expect(reader(page).locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  const bar = reader(page).locator('.rd-toolbar')
  expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(sidebar(page).locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(number(page)).toHaveValue('7')
  await expect(reader(page).getByText('110%')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expectWhitePage()
  await expect(reader(page).locator('.rd-sheet[aria-current=page] .rd-text')).toContainText(quote)
  const pane = reader(page).locator('.rd-pane')
  await pane.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        el.addEventListener(
          'scroll',
          () => requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          { once: true },
        )
        el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
      }),
  )
  await expect(number(page)).toHaveValue('5')
  await expect(sidebar(page).locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(number(page)).toHaveValue('5')
  await expect(reader(page).locator('.rd-sheet[aria-current=page] canvas')).toBeInViewport()
  await expect
    .poll(() => pane.evaluate((el) => el.scrollTop / (el.scrollHeight - el.clientHeight)))
    .toBeCloseTo(0.5, 2)
})

test('文献对比保留单元格和出处，笔记修改不会覆盖原句', async ({ page }) => {
  await openPdf(page)
  await jumpToSeven(page)
  await selectQuote(page)
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await sidebar(page).getByRole('button', { name: /^笔记/ }).click()
  await fillNote(page, '# 文献筛选\n明确时间范围。')
  const actions = page.locator('.nt-root .page-actions')
  await page.getByLabel('笔记标题', { exact: true }).focus()
  await expect(page.locator('.nt-live .nt-h1')).toHaveText('文献筛选')
  await expect(page.locator('.nt-source blockquote')).toHaveText(quote)
  await sidebar(page)
    .getByRole('button', { name: /^文献库/ })
    .click()
  const library = page.locator('.lib-root')
  await library.getByRole('button', { name: '编辑文献信息' }).click()
  const metadata = page.getByRole('dialog', { name: '编辑文献信息' })
  await metadata.getByLabel('作者').fill('Lin')
  await metadata.getByLabel('标签').fill('综述，方法')
  await metadata.getByRole('button', { name: '保存' }).click()
  await library.getByLabel('筛选文献').fill('综述 lin 时间范围')
  await expect(library.locator('.lib-entry')).toHaveCount(1)
  await library.getByRole('checkbox').check()
  await library.getByRole('button', { name: /对比文献/ }).click()
  await library.getByRole('button', { name: /编辑方法/ }).click()
  const cell = page.getByRole('dialog', { name: '编辑方法' })
  await cell.getByLabel('关联摘录').selectOption({ index: 1 })
  await expect(cell.getByRole('textbox')).toHaveValue(quote)
  await cell.getByRole('textbox').fill('指定时间范围')
  await cell.getByRole('button', { name: '保存' }).click()
  await library.locator('.lib-source .cite').click()
  await expect(mark(page)).toBeInViewport()
  await reader(page).getByRole('button', { name: /^返回/ }).click()
  await expect(library.getByRole('button', { name: /编辑方法/ })).toContainText('指定时间范围')
  await library.getByRole('button', { name: '选择文献' }).click()
  await expect(library.getByLabel('筛选文献')).toHaveValue('综述 lin 时间范围')
  await sidebar(page).getByRole('button', { name: /^笔记/ }).click()
  await actions.getByRole('button', { name: '删除笔记', exact: true }).click()
  await expect(page.getByRole('button', { name: '撤销删除' })).toBeVisible()
  await openComparison(page)
  await expect(library.locator('.lib-source .cite')).toHaveAttribute('title', quote)
})

test('鼠标拖选 PDF 后直接解读，只有工具可读取所选的原句', async ({ page }) => {
  await setup(page)
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(pdf)
  await expect(reader(page).locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await jumpToSeven(page)
  const words = reader(page).locator('.rd-text span').filter({ hasText: quote })
  await words.scrollIntoViewIfNeeded()
  const rect = await words.boundingBox()
  if (!rect) throw new Error('无法读取原文位置')
  const y = rect.y + rect.height * 0.55
  await page.mouse.move(rect.x + 2, y)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width - 2, y, { steps: 12 })
  await page.mouse.up()
  await expect(page.locator('.rd-selection')).toBeVisible()
  await page.locator('.rd-selection').getByText('解读选区').click()
  await expect(page.locator('#right .exchange')).toContainText('合成回复 1')
  expect(JSON.stringify(await calls(page))).not.toContain('时间范围')
  expect((await reads(page))[0].text).toContain('时间范围')
  await expect(page.locator('#question')).toHaveValue('')
  await expect(page.locator('#right .selected-quote')).toHaveCount(0)
})

test('滚轮连续跨页，焦点没有蓝框，跨页选区按页标注', async ({ page }) => {
  await openPdf(page)
  const pane = reader(page).locator('.rd-pane')
  const first = pane.locator('[data-page="1"]')
  const second = pane.locator('[data-page="2"]')
  await pane.focus()
  await expect(pane).toBeFocused()
  await expect(pane).toHaveCSS('outline-style', 'none')
  await pane.hover()
  const height = await first.evaluate((el) => el.clientHeight)
  const distance = Math.round(height * 0.65)
  const origin = await pane.evaluate((el) => el.scrollTop)
  await page.mouse.wheel(0, distance)
  // WebKit can put both canvases on screen before the last wheel frame.
  await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeCloseTo(origin + distance, 0)
  await expect(first.locator('canvas')).toBeInViewport()
  await expect(second.locator('canvas')).toBeInViewport()
  await expect(reader(page).locator('.rd-scale')).toHaveText('100%')
  const before = await pane.evaluate((el) => el.scrollTop)
  await pane.evaluate((el) => {
    const from = el.querySelectorAll('[data-page="1"] .rd-text span')
    const to = el.querySelectorAll('[data-page="2"] .rd-text span')
    window.getSelection()!.setBaseAndExtent(to[2].firstChild!, 1, from[from.length - 2].firstChild!, 0)
  })
  await expect(page.getByRole('button', { name: '按页摘录' })).toBeVisible()
  await page.locator('.rd-selection').getByText('高亮').click()
  for (const sheet of [first, second]) await expect(sheet.locator('.rd-annotation')).toHaveCount(1)
  await pane.hover()
  await page.mouse.wheel(0, Math.round(height * 0.35))
  await expect(number(page)).toHaveValue('2')
  await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeCloseTo(before + Math.round(height * 0.35), 0)
  await pane.press('End')
  await expect(number(page)).toHaveValue('9')
  await expect(pane.locator('[data-page="9"] canvas')).toBeInViewport()
  await expect(first).toHaveCount(0)
  await pane.press('Home')
  await expect(number(page)).toHaveValue('1')
  await expect(first.locator('.rd-annotation')).toHaveCount(1)
})

test('滚轮与触控板围绕指针缩放，捏合比例从手势起点累计并受限', async ({ page }) => {
  await openPdf(page)
  await jumpToSeven(page)
  const pane = reader(page).locator('.rd-pane')
  const sheet = pane.locator('[data-page="7"]')
  const scale = reader(page).locator('.rd-scale')
  const cursor = await pane.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return {
      clientX: Math.round(box.left + box.width * 0.6),
      clientY: Math.round(box.top + box.height * 0.7),
    }
  })
  const position = () =>
    sheet.evaluate((el, { clientX, clientY }) => {
      const rect = el.getBoundingClientRect()
      return [(clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height]
    }, cursor)
  const wheel = (key: 'ctrlKey' | 'metaKey', deltaY: number) =>
    pane.evaluate((el, args) => el.dispatchEvent(new WheelEvent('wheel', args)), {
      ...cursor,
      [key]: true,
      deltaY,
      bubbles: true,
      cancelable: true,
    })
  const gesture = (type: string, scale: number) =>
    pane.evaluate(
      (el, args) => {
        const event = new MouseEvent(args.type, { ...args.cursor, cancelable: true, bubbles: true })
        return el.dispatchEvent(Object.assign(event, { scale: args.scale }))
      },
      { type, scale, cursor },
    )
  const [x, y] = await position()
  expect(await wheel('ctrlKey', -100)).toBe(false)
  await expect(scale).toHaveText('110%')
  expect(await wheel('metaKey', 100)).toBe(false)
  await expect(scale).toHaveText('100%')
  expect(await gesture('gesturestart', 1)).toBe(false)
  await gesture('gesturechange', 1.25)
  await expect(scale).toHaveText('125%')
  await gesture('gesturechange', 1.5)
  await expect(scale).toHaveText('150%')
  await expect.poll(() => sheet.locator('.rd-content').evaluate((el) => el.style.transform)).toBe('')
  const [afterX, afterY] = await position()
  expect(afterX).toBeCloseTo(x, 2)
  expect(afterY).toBeCloseTo(y, 2)
  await expect(number(page)).toHaveValue('7')
  await gesture('gesturechange', 4)
  await expect(scale).toHaveText('300%')
  await gesture('gesturechange', 0.25)
  await expect(scale).toHaveText('50%')
  await gesture('gestureend', 0.25)
  await scale.click()
  await expect(scale).toHaveText('100%')
})

test('跨页查找时滚动不会跳到另一半命中，Page Down 按可视高度继续阅读', async ({ page }) => {
  await openPdf(page)
  await jumpToSeven(page)
  await page.keyboard.press('Control+f')
  await reader(page).getByLabel('在文献中查找').fill('06 / 08 Vell')
  const pane = reader(page).locator('.rd-pane')
  for (const n of [7, 8]) {
    await expect(pane.locator('[data-page="' + n + '"] .rd-marks span').first()).toBeInViewport()
  }
  await pane.hover()
  const top = () => pane.evaluate((el) => el.scrollTop)
  const before = await top()
  await page.mouse.wheel(0, 200)
  await expect(number(page)).toHaveValue('8')
  await expect.poll(async () => Math.abs((await top()) - before - 200)).toBeLessThan(2)
  await page.keyboard.press('Escape')
  const height = await pane.evaluate((el) => el.clientHeight)
  const start = await top()
  await pane.press('PageDown')
  await expect.poll(async () => Math.abs((await top()) - start - height * 0.9)).toBeLessThan(2)
})

test('PDF 专注模式中 Esc 逐层退出查找、页码输入与标注，最后才退出专注', async ({ page }) => {
  await openPdf(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('专注模式').click()
  const focus = button('退出专注')
  await page.keyboard.press('Control+f')
  const query = reader(page).getByLabel('在文献中查找')
  await expect(query).toBeVisible()
  await query.press('Escape')
  await expect(query).toHaveCount(0)
  await expect(focus).toBeVisible()
  await number(page).fill('6')
  await number(page).press('Escape')
  await expect(number(page)).toHaveValue('1')
  await expect(focus).toBeVisible()
  await button('标注工具').click()
  await button('框选').click()
  await expect(reader(page).locator('.rd-draw').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(reader(page).locator('.rd-draw')).toHaveCount(0)
  await expect(focus).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button('专注模式')).toBeVisible()
})
