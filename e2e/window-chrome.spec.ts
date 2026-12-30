import { expect, test, type Page } from '@playwright/test'
import { setupShortcut } from './shortcutHost'
import { openComparison } from './openComparison'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const navX = (page: Page) =>
  page.locator('[data-sidebar-toggle="left"]').evaluate((el) => el.getBoundingClientRect().left)

test.use({ storageState: { cookies: [], origins: [] } })

async function expandFromRail(page: Page) {
  await button(page, '隐藏侧栏').click()
  await button(page, '项目导航').click()
}

test('默认单列，隐藏后正文占满左侧，键盘可连续切换且保留右栏与当前页面', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#rail')).toBeVisible()
  await expect(page.locator('#left')).toHaveCount(0)
  await page.locator('#rail').getByRole('button', { name: '笔记', exact: true }).click()
  const main = page.locator('#middle')
  const right = page.locator('#right')
  const original = (await main.boundingBox())!
  const side = await right.boundingBox()
  expect(original.x).toBeGreaterThan(0)
  await button(page, '隐藏侧栏').press('Enter')
  await expect(page.locator('#rail, #left')).toHaveCount(0)
  await expect(button(page, '项目导航')).toBeFocused()
  const hidden = (await main.boundingBox())!
  expect(hidden.x).toBe(0)
  expect(hidden.width).toBe(original.width + original.x)
  expect(await right.boundingBox()).toEqual(side)
  await page.keyboard.press('Space')
  await expect(button(page, '收起侧栏')).toBeFocused()
  await expect(page.locator('#left .nav[aria-current]')).toHaveText('笔记')
  await page.keyboard.press('Enter')
  await expect(button(page, '隐藏侧栏')).toBeFocused()
  await expect(page.locator('#rail [aria-current]')).toHaveAccessibleName('笔记')
  await button(page, '隐藏侧栏').click()
  await button(page, '专注模式').click()
  await button(page, '退出专注').click()
  await page.setViewportSize({ width: 900, height: 600 })
  await expect(page.locator('#left, #rail')).toHaveCount(0)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('#left, #rail')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#rail')).toBeVisible()
})

test('启动时的左栏偏好独立于窗口内的临时切换', async ({ page }) => {
  await page.goto('/')
  await button(page, '设置').click()
  await button(page, '侧栏').click()
  const field = page.getByRole('combobox', { name: '启动时的左栏' })
  await expect(field).toHaveValue('compact')
  await field.selectOption('hidden')
  await page.keyboard.press('Escape')
  await expect(page.locator('#rail')).toBeVisible()
  await page.reload()
  await expect(button(page, '项目导航')).toBeVisible()
  await expect(page.locator('#left, #rail')).toHaveCount(0)
  await button(page, '项目导航').click()
  await button(page, '设置').click()
  await button(page, '侧栏').click()
  await field.selectOption('full')
  await page.reload()
  await expect(page.locator('#left')).toBeVisible()
})

test('左右栏图标只填充已展开的一侧，专注模式下均为空心', async ({ page }) => {
  await page.goto('/')
  const check = async (side: 'left' | 'right', name: string, expanded: boolean) => {
    const toggle = button(page, name)
    await expect(toggle).toHaveAttribute('aria-expanded', String(expanded))
    await expect(toggle.locator('svg')).toBeVisible()
    const fill = toggle.locator('rect[fill="currentColor"]')
    await expect(fill).toHaveCount(expanded ? 1 : 0)
    if (expanded) {
      const icon = (await toggle.locator('svg').boundingBox())!
      const bar = (await fill.boundingBox())!
      expect(bar.x + bar.width / 2 < icon.x + icon.width / 2).toBe(side === 'left')
    }
    await expect(page.locator('#' + side)).toBeVisible({ visible: expanded })
  }
  await expandFromRail(page)
  await check('left', '收起侧栏', true)
  await check('right', '收起右栏', true)
  await button(page, '收起侧栏').click()
  await expect(button(page, '隐藏侧栏').locator('rect[fill="currentColor"]')).toHaveAttribute('width', '2')
  await button(page, '隐藏侧栏').click()
  await check('left', '项目导航', false)
  await check('right', '收起右栏', true)
  await button(page, '收起右栏').press('Enter')
  await check('right', '打开 Vell', false)
  await button(page, '项目导航').press('Space')
  await check('left', '收起侧栏', true)
  await check('right', '打开 Vell', false)
  await button(page, '打开 Vell').click()
  await check('right', '收起右栏', true)
  await button(page, '专注模式').click()
  await check('left', '项目导航', false)
  await check('right', '打开 Vell', false)
})

test('窄窗展开右栏后，切换按钮在浮层内可直接收起右栏', async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 630 })
  await page.goto('/')
  await button(page, '打开 Vell').click()
  await expect(button(page, '收起右栏')).toHaveCount(1)
  await page.locator('#right').getByRole('button', { name: '收起右栏' }).click()
  await expect(button(page, '打开 Vell')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#right')).toHaveCount(0)
})

test('精简侧栏保留模块与项目切换，专注模式退出后恢复', async ({ page }) => {
  await page.goto('/')
  const rail = page.locator('#rail')
  const link = (name: string) => rail.getByRole('button', { name, exact: true })
  await expect(rail).toBeVisible()
  await expect(link('项目概览')).toHaveAttribute('aria-current', 'page')
  await expect(link('研究计划')).toHaveCount(0)
  expect(await rail.evaluate((el) => el.clientWidth)).toBeLessThan(54)
  await link('笔记').hover()
  const hint = page.getByRole('tooltip')
  await expect(hint).toHaveText('笔记')
  expect((await hint.boundingBox())!.x).toBeGreaterThan((await rail.boundingBox())!.width)
  await link('笔记').click()
  await expect(link('笔记')).toHaveAttribute('aria-current', 'page')
  await link('切换项目').click()
  await expect(page.getByLabel('项目名称')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '专注模式').click()
  await expect(rail).toHaveCount(0)
  await button(page, '退出专注').click()
  await expect(link('笔记')).toHaveAttribute('aria-current', 'page')
  await page.setViewportSize({ width: 900, height: 600 })
  await expect(link('设置')).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(rail).toBeVisible()
  await expandFromRail(page)
  await expect(page.locator('#left .nav[aria-current]')).toHaveText('笔记')
})

test('搜索弹窗将范围放在结果下方，切换范围后可直接继续输入', async ({ page }) => {
  await page.goto('/')
  await page.locator('#rail').getByRole('button', { name: '搜索', exact: true }).click()
  const search = page.getByRole('dialog', { name: '搜索项目' })
  const field = search.getByRole('searchbox')
  const scopes = search.getByLabel('检索范围')
  await expect(field).toBeFocused()
  await expect(search.locator('.search-heading').first()).toHaveText('快捷访问')
  const list = await search.locator('.search-results').boundingBox()
  expect((await scopes.boundingBox())!.y).toBeGreaterThanOrEqual(list!.y + list!.height - 1)
  await field.fill('未命名')
  const drafts = scopes.getByRole('button', { name: '文稿' })
  await drafts.click()
  await expect(drafts).toHaveAttribute('aria-pressed', 'true')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('未命名')
  await field.press('Enter')
  await expect(search).toHaveCount(0)
  await expect(page.locator('#rail [aria-current]')).toHaveAccessibleName('写作')
})

test('精简与完整侧栏不单列文献对比，宽窗分屏可展开，文献库可往返对比表', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  const sidebar = page.locator('#rail, #left')
  const compare = sidebar.getByRole('button', { name: '文献对比', exact: true })
  const library = sidebar.getByRole('button', { name: '文献库', exact: true })
  await expect(page.locator('#rail')).toBeVisible()
  await expect(compare).toHaveCount(0)
  await button(page, '分屏写作').click()
  await expect(page.getByRole('separator', { name: '调整写作区宽度' })).toBeVisible()
  await expandFromRail(page)
  await expect(page.locator('#left')).toBeVisible()
  await expect(compare).toHaveCount(0)
  await openComparison(page)
  await expect(page.locator('.lib-table')).toBeVisible()
  await expect(library).toHaveAttribute('aria-current', 'page')
  await library.click()
  await expect(page.locator('.lib-entry')).toHaveCount(1)
  await expect(page.locator('.lib-table')).toHaveCount(0)
})

async function macDesktop(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
    const attach = () => {
      type Ipc = { invoke: (cmd: string, args: unknown) => Promise<unknown> }
      const ipc = (window as unknown as { __TAURI_INTERNALS__: Ipc }).__TAURI_INTERNALS__
      const original = ipc.invoke.bind(ipc)
      let pdf: unknown
      ipc.invoke = async (cmd, args) => {
        if (cmd === 'plugin:window|is_fullscreen') return sessionStorage.getItem('fullscreen') === 'true'
        if (cmd === 'store_pdf') {
          pdf = args
          return
        }
        if (cmd === 'read_pdf') return pdf
        return original(cmd, args)
      }
    }
    window.addEventListener('test-workspace-start', attach, { once: true })
  })
  await setupShortcut(page)
  await expect(page.locator('html')).toHaveAttribute('data-macos', 'windowed')
}

for (const mac of [true, false]) {
  test((mac ? 'macOS' : 'Windows') + ' 搜索紧邻侧栏开关，组合键只在设置中展示', async ({ page }) => {
    if (mac) await macDesktop(page)
    else {
      await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }))
      await setupShortcut(page)
    }
    const search = button(page, '搜索')
    let compactX = 0
    for (const name of ['隐藏侧栏', '项目导航', '收起侧栏']) {
      const toggle = button(page, name)
      await expect(search).toHaveText('')
      await expect(search.locator('svg')).toHaveCount(1)
      const box = (await search.boundingBox())!
      const next = (await toggle.boundingBox())!
      if (name === '隐藏侧栏') compactX = next.x
      if (name === '项目导航') expect(next.x).toBe(compactX)
      expect(box.x).toBeGreaterThanOrEqual(mac ? 84 : 0)
      expect(box.y).toBe(next.y)
      expect(next.x - box.x - box.width).toBeGreaterThanOrEqual(0)
      expect(next.x - box.x - box.width).toBeLessThanOrEqual(4)
      expect(next.x + next.width).toBeLessThanOrEqual((await button(page, '后退').boundingBox())!.x)
      await search.hover()
      await expect(page.getByRole('tooltip')).toHaveText('搜索')
      await search.click()
      await expect(page.getByRole('searchbox')).toBeFocused()
      await page.keyboard.press('Escape')
      await toggle.click()
    }
    await page.keyboard.press(mac ? 'Meta+k' : 'Control+k')
    await expect(page.getByRole('searchbox')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.locator('kbd')).toHaveCount(0)
    await button(page, '设置').click()
    await button(page, '快捷键').click()
    const shortcuts = page.getByRole('region', { name: '快捷键' })
    await expect(shortcuts.locator('dt').first()).toHaveText('搜索')
    await expect(shortcuts.locator('kbd').first()).toHaveText(mac ? '⌘ K' : 'Ctrl + K')
    await expect(shortcuts.locator('.row').filter({ hasText: '撤销标注' }).locator('kbd')).toHaveText(
      mac ? '⌘ Z' : 'Ctrl + Z',
    )
    await expect(shortcuts.getByText(mac ? '⌥ ⇧ V' : 'Alt + Shift + V', { exact: true })).toBeVisible()
    await expect(shortcuts.getByRole('heading')).toHaveText([
      '工作区',
      '阅读',
      '笔记',
      '写作',
      '思维导图',
      '绘图',
      '对话',
    ])
  })
}

test('macOS 顶栏只在空白处拖窗，收起侧栏后随全屏切换留出或收回窗口按钮位置', async ({ page }) => {
  await macDesktop(page)
  await expandFromRail(page)
  for (const selector of ['.lefttop', 'header.top', '.panel-tabs']) {
    await expect(page.locator(selector)).toHaveAttribute('data-tauri-drag-region')
  }
  await expect(page.locator('#left .brand')).toBeHidden()
  await expect(page.locator('button[data-tauri-drag-region], .tab[data-tauri-drag-region]')).toHaveCount(0)
  await button(page, '收起侧栏').click()
  await expect.poll(() => navX(page)).toBeGreaterThanOrEqual(84)
  for (const fullscreen of [true, false]) {
    await page.evaluate((value) => {
      sessionStorage.setItem('fullscreen', String(value))
      window.dispatchEvent(new Event('resize'))
    }, fullscreen)
    await expect(page.locator('html')).toHaveAttribute('data-macos', fullscreen ? 'fullscreen' : 'windowed')
    if (fullscreen) await expect.poll(() => navX(page)).toBeLessThan(40)
    else await expect.poll(() => navX(page)).toBeGreaterThanOrEqual(84)
  }
  await expandFromRail(page)
  await expect(button(page, '收起侧栏')).toBeVisible()
})

test('macOS 顶栏拖动标签可以重新排序，标签挤满后仍能拖动专注窗口', async ({ page }) => {
  await macDesktop(page)
  await expandFromRail(page)
  const open = (name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
  await open('笔记')
  const tabs = page.locator('header.top .tab')
  await tabs.nth(1).dragTo(tabs.first())
  await expect(tabs.first()).toContainText('笔记')
  await expect(tabs.first()).toHaveClass(/selected/)
  for (const name of ['绘图', '实验', '投稿', '文献库', '证据关系', '思维导图', '写作']) await open(name)
  await button(page, '专注模式').click()
  await expect.poll(() => navX(page)).toBeGreaterThanOrEqual(84)
  await expect(tabs.locator('[aria-current="page"]')).toBeInViewport()
  const gap = page.locator('header.top > .fill[data-tauri-drag-region]')
  await expect.poll(() => gap.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(32)
  await button(page, '退出专注').click()
  await expect(button(page, '收起侧栏')).toBeVisible()
})

test('macOS 最小窗口分屏时，项目导航、当前标签和右端操作仍可使用', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await macDesktop(page)
  await page.getByText(/打开示例文献/).click()
  await button(page, '分屏写作').click()
  const divider = page.getByRole('separator', { name: '调整写作区宽度' })
  await button(page, '隐藏侧栏').click()
  await divider.press('Home')
  await expect(divider).toHaveAttribute('aria-valuenow', '40')
  await expect.poll(() => navX(page)).toBeGreaterThanOrEqual(84)
  const top = page.locator('header.top')
  await expect.poll(() => top.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(top.locator('.tab.selected > button').first()).toBeInViewport()
  await button(page, '打开 Vell').click()
  await expect(page.locator('.panel-tabs')).toBeVisible()
})

for (const platform of ['MacIntel', 'Win32']) {
  const host = platform === 'Win32' ? 'Windows 桌面端' : 'macOS 浏览器'
  test(host + '保留品牌且不预留系统按钮区域', async ({ page }) => {
    await page.addInitScript((value) => {
      Object.defineProperty(navigator, 'platform', { value })
    }, platform)
    if (platform === 'Win32') await setupShortcut(page)
    else await page.goto('/')
    await expandFromRail(page)
    await expect(page.locator('#left .brand')).toBeVisible()
    await expect(page.locator('html[data-macos], header.top[data-tauri-drag-region]')).toHaveCount(0)
    await button(page, '收起侧栏').click()
    await expect.poll(() => navX(page)).toBeLessThan(40)
  })
}
