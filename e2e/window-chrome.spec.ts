import { expect, test, type Page } from '@playwright/test'
import { setupShortcut } from './shortcutHost'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const navX = (page: Page) => button(page, '项目导航').evaluate((el) => el.getBoundingClientRect().left)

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

test('macOS 顶栏只在空白处拖窗，收起侧栏后随全屏切换留出或收回窗口按钮位置', async ({ page }) => {
  await macDesktop(page)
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
  await button(page, '项目导航').click()
  await expect(button(page, '收起侧栏')).toBeVisible()
})

test('macOS 顶栏拖动标签可以重新排序，标签挤满后仍能拖动专注窗口', async ({ page }) => {
  await macDesktop(page)
  const open = (name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
  await open('笔记')
  const tabs = page.locator('header.top .tab')
  await tabs.nth(1).dragTo(tabs.first())
  await expect(tabs.first()).toContainText('笔记')
  await expect(tabs.first()).toHaveClass(/selected/)
  for (const name of ['研究计划', '实验', '投稿', '文献库', '证据关系', '工具', '写作']) await open(name)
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
    await expect(page.locator('#left .brand')).toBeVisible()
    await expect(page.locator('html[data-macos], header.top[data-tauri-drag-region]')).toHaveCount(0)
    await button(page, '收起侧栏').click()
    await expect.poll(() => navX(page)).toBeLessThan(40)
  })
}
