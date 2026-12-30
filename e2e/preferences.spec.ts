import { expect, test, type Page } from '@playwright/test'
import { setupShortcut } from './shortcutHost'
const action = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const pref = (page: Page) => page.locator('#left').getByText('设置', { exact: true }).click()

test('应用更新需主动开启启动检查，允许取消下载，签名通过且保存完成后才能安装', async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener('test-workspace-start', () => {
      type Args = { progress: { onmessage: (value: { percent: number; delta: boolean }) => void }; version: string }
      type Bridge = { invoke: (name: string, args: Args) => Promise<unknown> }
      const native = (window as unknown as { __TAURI_INTERNALS__: Bridge }).__TAURI_INTERNALS__
      const invoke = native.invoke.bind(native)
      let cancel: (() => void) | undefined
      let downloads = 0
      native.invoke = async (name, args) => {
        if (name === 'check_app_update') {
          if (!sessionStorage.getItem('checks')) {
            sessionStorage.setItem('checks', '1')
            throw '无法连接 GitHub，请检查网络后重试。'
          }
          return {
            status: 'available',
            currentVersion: '1.0.0',
            latestVersion: '1.1.0',
            notes: '- **阅读**　保留位置',
            canInstall: true,
            deltaBytes: 1048576,
            fullBytes: 8388608,
          }
        }
        if (name === 'download_app_update') {
          downloads++
          args.progress.onmessage({ percent: 35, delta: true })
          if (downloads === 2) args.progress.onmessage({ percent: 12, delta: false })
          if (downloads <= 2)
            return new Promise<boolean>((resolve) => { cancel = () => resolve(false) })
          if (downloads === 3) throw '更新签名或版本校验失败，已停止安装。'
          return args.version === '1.1.0'
        }
        if (name === 'cancel_app_update') return cancel?.()
        if (name === 'install_app_update') {
          sessionStorage.setItem('installed', args.version)
          return
        }
        return invoke(name, args)
      }
    })
  })
  await setupShortcut(page)
  await pref(page)
  await action(page, '关于')
  const startup = page.getByLabel('启动时检查更新')
  await expect(startup).not.toBeChecked()
  expect(await page.evaluate(() => sessionStorage.getItem('checks'))).toBeNull()
  await page.getByRole('button', { name: '检查更新' }).press('Enter')
  await expect(page.getByRole('alert')).toContainText('无法连接 GitHub')
  await startup.check()
  await page.setViewportSize({ width: 900, height: 600 })
  await page.reload()
  await action(page, '查看 Vell 1.1.0 更新')
  await expect(page.getByLabel('更新说明')).toContainText('保留位置')
  await expect(page.getByText('增量更新 1.0 MiB · 节省 7.0 MiB')).toBeVisible()
  await action(page, '下载更新')
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '35')
  await action(page, '取消下载')
  await action(page, '下载更新')
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '12')
  await expect(page.getByText('已切换到完整包 · 8.0 MiB')).toBeVisible()
  await action(page, '取消下载')
  await action(page, '下载更新')
  await expect(page.getByRole('alert')).toContainText('校验失败')
  await expect(page.getByRole('button', { name: '安装并重启' })).toHaveCount(0)
  await action(page, '下载更新')
  await expect(page.getByRole('status')).toContainText('已通过签名校验')
  await action(page, '移除下载')
  await expect(page.getByRole('button', { name: '安装并重启' })).toHaveCount(0)
  await action(page, '下载更新')
  await page.evaluate(() => window.addEventListener('vell-request-close', (e) => e.preventDefault(), { once: true }))
  await action(page, '安装并重启')
  await expect(page.getByRole('alert')).toContainText('未保存')
  const installed = () => page.evaluate(() => sessionStorage.getItem('installed'))
  expect(await installed()).toBeNull()
  await action(page, '安装并重启')
  await expect.poll(installed).toBe('1.1.0')
})

test('隐藏侧栏入口仍可从搜索进入，修改外观、诊断与恢复显示', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill('私有研究内容')
  await pref(page)
  await page.getByLabel('外观').selectOption('dark')
  await action(page, '侧栏')
  await page.getByRole('dialog').getByLabel('实验').uncheck()
  await action(page, '关于')
  await action(page, '预览诊断信息')
  const diagnostics = page.getByLabel('本机诊断信息')
  await expect(diagnostics).toHaveValue(/Vell.*\n运行环境/)
  await expect(diagnostics).not.toHaveValue(/研究内容|我的研究|localhost|127\.0/)
  await page.keyboard.press('Escape')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const entry = page.locator('#left .nav').filter({ hasText: '实验' })
  await expect(entry).toHaveCount(0)
  await page.keyboard.press('Control+k')
  const search = page.getByRole('dialog', { name: '搜索项目' })
  await search.getByRole('searchbox').fill('实验')
  await search.getByRole('button', { name: /实验.*前往/ }).click()
  await expect(page.getByRole('heading', { name: /实验/ }).first()).toBeVisible()
  await pref(page)
  await action(page, '侧栏')
  await action(page, '全部显示')
  await page.keyboard.press('Escape')
  await expect(entry).toBeVisible()
})

async function simulate(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string, args: { purpose: string }) => {
          if (name === 'presence_status') return 'available'
          if (name === 'verify_presence') {
            sessionStorage.setItem('purpose', args.purpose)
            return sessionStorage.getItem('result') === 'approve'
          }
          throw Error(name)
        },
      },
    })
  })
}

const setApproval = (page: Page, approve: boolean) =>
  page.evaluate((ok) => sessionStorage.setItem('result', ok ? 'approve' : 'cancel'), approve)
test('模拟系统验证，拒绝启用、冷启动遮挡、手动锁定中的未保存对话框、取消解锁与停用', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill('工作正文')
  await simulate(page)
  await pref(page)
  await action(page, '隐私')
  await action(page, '启用应用锁')
  await expect(page.getByRole('status')).toContainText('未通过系统验证')
  await setApproval(page, true)
  await action(page, '启用应用锁')
  await expect(page.getByRole('button', { name: '关闭应用锁' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await page.getByRole('searchbox').fill('待处理内容')
  await page.keyboard.press('Control+Shift+l')
  const screen = page.getByRole('dialog', { name: 'Vell 已锁定' })
  await expect(screen).toBeVisible()
  await expect(screen.getByRole('img', { name: 'Vell' })).toHaveText('ell')
  await expect(page.locator('#shell')).not.toBeVisible()
  await page.keyboard.press('Escape')
  await expect(screen).toBeVisible()
  await setApproval(page, false)
  await action(page, '解锁工作区')
  await expect(screen).toContainText('未通过系统验证')
  await setApproval(page, true)
  await action(page, '解锁工作区')
  await expect(page.getByRole('searchbox')).toHaveValue('待处理内容')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(screen).toBeVisible()
  await expect(page.locator('#shell')).toHaveCount(0)
  await simulate(page)
  // Return to normal web mode before mounting the workspace and its native listeners.
  await page.evaluate(() => {
    const host = (
      window as unknown as { __TAURI_INTERNALS__: { invoke: (name: string) => Promise<boolean> } }
    ).__TAURI_INTERNALS__
    host.invoke = async (name: string) => {
      if (name !== 'verify_presence') throw Error(name)
      Object.assign(window, { isTauri: false })
      return true
    }
  })
  await action(page, '解锁工作区')
  await expect(page.getByLabel('段落正文')).toHaveValue('工作正文')
  await simulate(page)
  await pref(page)
  await action(page, '隐私')
  await setApproval(page, false)
  await action(page, '关闭应用锁')
  await expect(page.getByRole('status')).toContainText('未通过系统验证')
  await setApproval(page, true)
  await action(page, '关闭应用锁')
  await expect(page.getByRole('button', { name: '启用应用锁' })).toBeEnabled()
  await page.reload()
  await expect(page.getByLabel('段落正文')).toHaveValue('工作正文')
})

test('一分钟闲置、失焦及停用验证窗口抢焦后重新启用', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await expect(page.locator('#left')).toBeVisible()
  await simulate(page)
  await setApproval(page, true)
  await pref(page)
  await action(page, '隐私')
  await action(page, '启用应用锁')
  await page.getByLabel('闲置后锁定').selectOption('1')
  await expect(page.getByLabel('窗口失去焦点时锁定')).toBeEnabled()
  await page.clock.fastForward(61000)
  const gate = page.getByRole('dialog', { name: 'Vell 已锁定' })
  await expect(gate).toBeVisible()
  await action(page, '解锁工作区')
  await page.getByLabel('窗口失去焦点时锁定').check()
  await expect(page.getByRole('button', { name: '关闭应用锁' })).toBeEnabled()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(gate).toBeVisible()
  await action(page, '解锁工作区')
  await page.evaluate(() => {
    const host = (
      window as unknown as { __TAURI_INTERNALS__: { invoke: (name: string) => Promise<boolean> } }
    ).__TAURI_INTERNALS__
    const before = host.invoke
    host.invoke = async (cmd) => {
      if (cmd === 'verify_presence') {
        window.dispatchEvent(new Event('blur'))
        return true
      }
      return before(cmd)
    }
  })
  await action(page, '关闭应用锁')
  await expect(page.getByRole('button', { name: '启用应用锁' })).toBeEnabled()
  await action(page, '启用应用锁')
  await expect(page.getByRole('button', { name: '关闭应用锁' })).toBeEnabled()
  await expect(gate).not.toBeVisible()
})

test('桌面退出时保护表单，锁屏期间不弹出确认框，解锁后仍能编辑', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await simulate(page)
  await pref(page)
  await action(page, '隐私')
  await setApproval(page, true)
  await action(page, '启用应用锁')
  await expect(page.getByRole('button', { name: '关闭应用锁' })).toBeEnabled()
  await page.keyboard.press('Escape')
  await page.locator('#left .nav').filter({ hasText: '实验' }).first().click()
  await action(page, '记录实验')
  const input = page.getByLabel('实验名称')
  const exit = () =>
    page.evaluate(() => window.dispatchEvent(new Event('vell-request-close', { cancelable: true })))
  const unload = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
  const notice = page.locator('dialog[aria-label="放弃未保存的更改？"]')
  expect(await exit()).toBe(true)
  await input.fill('第三次对照')
  expect(await unload()).toBe(false)
  await page.keyboard.press('Control+Shift+l')
  await expect(page.getByRole('dialog', { name: 'Vell 已锁定' })).toBeVisible()
  expect(await exit()).toBe(false)
  await expect(notice).toHaveCount(0)
  await expect(page.locator('#shell')).not.toBeVisible()
  await action(page, '解锁工作区')
  await expect(input).toHaveValue('第三次对照')
  expect(await exit()).toBe(false)
  await expect(notice).toBeVisible()
  await action(page, '继续编辑')
  await expect(input).toBeFocused()
  await action(page, '保存记录')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await exit()).toBe(true)
})
