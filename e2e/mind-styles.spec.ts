import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const styles = (scope: Page | Locator) => scope.getByRole('group', { name: '导图风格', exact: true })
const layouts = (scope: Page | Locator) => scope.getByRole('group', { name: '导图布局', exact: true })
const canvas = (page: Page) => page.locator('.mm-canvas .map-container')
const active = (page: Page) => canvas(page).locator('.me-tpc.selected .text')
const topic = (page: Page, name: string) => canvas(page).locator('.me-tpc').filter({ hasText: name })

async function readingMap(page: Page) {
  await page.goto('/')
  await button(page, '思维导图').click()
  await page.getByLabel('导图名称').fill('文献综述')
  await button(page, '论文精读').click()
}

async function edit(page: Page, text: string) {
  const editor = page.getByRole('textbox', { name: '节点文字' })
  await expect(editor).toBeFocused()
  await editor.fill(text)
  await editor.press('Enter')
  await expect(active(page)).toHaveText(text)
}

async function reloadSaved(page: Page) {
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
}

test('新建精读导图时可指定风格与布局，重新打开后保留画布和面板中的选择', async ({ page }) => {
  await readingMap(page)
  await page.locator('summary').filter({ hasText: '风格与布局' }).click()
  await expect(styles(page).locator('.mm-preset-title')).toHaveText(['经典', '手绘'])
  await expect(styles(page).locator('button[aria-pressed]')).toHaveCount(16)
  await expect(layouts(page).locator('button[aria-pressed]')).toHaveCount(4)
  await button(styles(page), '工程蓝图').click()
  await button(layouts(page), '向右').click()
  await button(page, '新建导图').click()

  const checkCanvas = async () => {
    await expect(active(page)).toHaveText('文献综述')
    await expect(canvas(page)).toHaveAttribute('data-mind-style', 'blueprint')
    await expect(canvas(page).locator('.me-main.rhs')).toContainText('研究背景')
    await expect(canvas(page).locator('.me-main.lhs .me-tpc')).toHaveCount(0)
  }
  await checkCanvas()
  await reloadSaved(page)
  await checkCanvas()
  const palette = button(page, '导图风格')
  await expect(palette).toHaveText('')
  await expect(palette.locator('svg')).toBeVisible()
  await palette.hover()
  await expect(page.getByRole('tooltip')).toHaveText('导图风格')
  await palette.click()
  const panel = page.getByRole('complementary', { name: '风格与布局' })
  await expect(styles(panel).locator('.mm-preset-title')).toHaveText(['经典', '手绘'])
  await expect(styles(panel).getByRole('button', { pressed: true })).toHaveAccessibleName('工程蓝图')
  await expect(layouts(panel).getByRole('button', { pressed: true })).toHaveAccessibleName('向右')
})

test('切换风格和布局保留选中的折叠分支，与文字编辑共用撤销和重做顺序', async ({ page }) => {
  await readingMap(page)
  await button(page, '新建导图').click()
  await expect(active(page)).toHaveText('文献综述')
  await topic(page, '问题定义').click()
  await button(page, '添加子节点').click()
  await edit(page, '约束条件')
  await topic(page, '问题定义').click()
  await button(page, '折叠分支').click()
  await expect(topic(page, '约束条件')).toHaveCount(0)
  await button(page, '导图风格').click()
  const panel = page.getByRole('complementary', { name: '风格与布局' })
  await button(styles(panel), '马卡龙').click()
  await expect(canvas(page)).toHaveAttribute('data-mind-style', 'pastel')
  await expect(active(page)).toHaveText('问题定义')
  await button(layouts(panel), '向下').click()
  await expect(canvas(page).locator('.me-nodes.down')).toBeVisible()
  await expect(active(page)).toHaveText('问题定义')
  await expect(topic(page, '约束条件')).toHaveCount(0)

  await button(page, '编辑节点').click()
  await edit(page, '问题与假设')
  const undo = button(page, '撤销')
  await undo.click()
  await expect(active(page)).toHaveText('问题定义')
  await expect(canvas(page).locator('.me-nodes.down')).toBeVisible()
  await undo.click()
  await expect(canvas(page).locator('.me-main.lhs')).toContainText('问题定义')
  await expect(canvas(page).locator('.me-main.rhs')).toContainText('研究方法')
  await expect(canvas(page)).toHaveAttribute('data-mind-style', 'pastel')
  await undo.click()
  await expect(canvas(page)).toHaveAttribute('data-mind-style', 'vell')
  await expect(topic(page, '约束条件')).toHaveCount(0)
  await undo.click()
  await expect(topic(page, '约束条件')).toBeVisible()

  const redo = button(page, '重做')
  await redo.click()
  await expect(topic(page, '约束条件')).toHaveCount(0)
  await redo.click()
  await expect(canvas(page)).toHaveAttribute('data-mind-style', 'pastel')
  await redo.click()
  await expect(canvas(page).locator('.me-nodes.down')).toBeVisible()
  await redo.click()
  await expect(active(page)).toHaveText('问题与假设')
  await reloadSaved(page)
  await expect(active(page)).toHaveText('问题与假设')
  await expect(canvas(page)).toHaveAttribute('data-mind-style', 'pastel')
  await expect(canvas(page).locator('.me-nodes.down')).toBeVisible()
  await expect(topic(page, '约束条件')).toHaveCount(0)
})

test('四种手绘风格更新边框和连线，保留选中节点与手动缩放，切回经典时清除手绘图层', async ({ page }) => {
  await readingMap(page)
  await button(page, '新建导图').click()
  await expect(active(page)).toHaveText('文献综述')
  await topic(page, '问题定义').click()
  await button(page, '导图风格').click()
  const picker = styles(page.getByRole('complementary', { name: '风格与布局' }))
  const zoom = page.locator('.mm-zoom')
  await zoom.click()
  await expect(zoom).toHaveText('100%')
  await button(page, '放大导图').click()
  await expect(zoom).toHaveText('110%')

  const board = canvas(page)
  const branches = board.locator('.me-main .me-tpc')
  const count = await branches.count()
  const connector = board.locator('.lines path[d]').first()
  await expect(connector).toHaveAttribute('d', /\S/)
  const classic = (await connector.getAttribute('d'))!
  for (const [name, id] of [
    ['铅笔草稿', 'pencil'],
    ['彩色马克笔', 'marker'],
    ['蜡笔手帐', 'crayon'],
    ['黑板粉笔', 'chalk'],
  ]) {
    await button(picker, name).click()
    await expect(picker.getByRole('button', { pressed: true })).toHaveAccessibleName(name)
    await expect(board).toHaveAttribute('data-mind-style', id)
    await expect(board.locator('.me-root .me-tpc svg.mm-sketch')).toHaveCount(1)
    await expect(branches.locator('svg.mm-sketch')).toHaveCount(count)
    await expect(branches.filter({ has: page.locator('svg.mm-sketch') })).toHaveCount(count)
    await expect(connector).toHaveAttribute('d', /\S/)
    await expect(connector).not.toHaveAttribute('d', classic)
    await expect(active(page)).toHaveText('问题定义')
    await expect(zoom).toHaveText('110%')
  }

  await button(picker, 'Vell 经典').click()
  await expect(board).toHaveAttribute('data-mind-style', 'vell')
  await expect(board.locator('svg.mm-sketch')).toHaveCount(0)
  await expect(connector).toHaveAttribute('d', classic)
  await expect(active(page)).toHaveText('问题定义')
  await expect(zoom).toHaveText('110%')
})

test('手绘导出时中心主题的深色笔迹仍显示在底色上方', async ({ page }) => {
  await readingMap(page)
  await button(page, '新建导图').click()
  await button(page, '导图风格').click()
  await button(styles(page), '彩色马克笔').click()
  const bounds = await canvas(page)
    .locator('.me-nodes')
    .evaluate((nodes) => {
      const box = nodes.getBoundingClientRect()
      const root = nodes.querySelector('.me-root .me-tpc')!.getBoundingClientRect()
      return {
        left: (root.left - box.left) / box.width,
        top: (root.top - box.top) / box.height,
        width: root.width / box.width,
      }
    })
  await button(page, '导出导图').click()
  const result = page.waitForEvent('download')
  await button(page, '导出 PNG 图片').click()
  const png = await readFile(await (await result).path())
  // The edge above the text contains only the rough dark outline and the pale fill.
  const dark = await page.evaluate(
    async ({ bounds, bytes }) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
      const width = Math.round(bounds.width * image.width)
      const ctx = new OffscreenCanvas(width, 8).getContext('2d')!
      ctx.drawImage(image, -Math.round(bounds.left * image.width), 4 - Math.round(bounds.top * image.height))
      image.close()
      const { data } = ctx.getImageData(0, 0, width, 8)
      let count = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] < 130 && data[i + 3] > 200) count++
      return count / width
    },
    { bounds, bytes: [...png] },
  )
  expect(dark).toBeGreaterThan(0.35)
})
