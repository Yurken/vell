import { test, expect, type Page } from '@playwright/test'
import { openModelSettings as open } from './openModelSettings'
import { button, send } from './assistantFixture'
import { setupShortcut } from './shortcutHost'

const key = (page: Page) => page.getByLabel('API 密钥', { exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: '模型设置' })
const synthetic = 'fixture-only-vell'
const replacement = 'fixture-replacement-vell'

// Install before workspace startup. The simulated native database keeps only
// the fixture version, so neither workspace storage nor mock requests need keys.
async function setup(page: Page) {
  await page.addInitScript(({ synthetic, replacement }) => {
    type Endpoint = { model: string; provider: string; baseUrl: string; legacy?: boolean }
    type Args = {
      action?: string
      endpoint?: Endpoint
      secret?: string
      locked?: boolean
      request?: Endpoint & Record<string, unknown>
      onEvent?: { onmessage: (event: object) => void }
    }
    const matches = (config: Endpoint) =>
      config.model === 'local-test' &&
      config.provider === 'openai' &&
      config.baseUrl === 'https://mock.invalid/v1'
    const version = (config: Endpoint, legacy = false) => {
      if (!matches(config)) return null
      if (legacy && !sessionStorage.getItem('key-version') && sessionStorage.getItem('legacy-key'))
        sessionStorage.setItem('key-version', 'original')
      return sessionStorage.getItem('key-version')
    }
    window.addEventListener('test-workspace-start', () => {
      type Bridge = { invoke: (cmd: string, args: Args) => Promise<unknown> }
      const ipc = (window as unknown as { __TAURI_INTERNALS__: Bridge }).__TAURI_INTERNALS__
      const invoke = ipc.invoke.bind(ipc)
      let unlocked = false
      ipc.invoke = async (cmd, args) => {
        if (cmd === 'presence_status') return 'available'
        if (cmd === 'verify_presence') return true
        if (cmd === 'set_tray_lock') {
          unlocked = !args.locked
          return
        }
        if (cmd === 'model_credential') {
          const { action, secret, endpoint } = args
          if (!unlocked || document.documentElement.dataset.vellLocked) {
            sessionStorage.setItem('premature-access', 'yes')
            throw Error('工作区未解锁')
          }
          if (!endpoint || (action !== 'store' && secret)) throw Error('无效的密钥请求')
          if (action === 'load') {
            const value = version(endpoint, endpoint.legacy)
            return value === 'original' ? synthetic : value === 'updated' ? replacement : null
          }
          if (!matches(endpoint)) throw Error('错误的密钥配置')
          if (action === 'store' && (secret === synthetic || secret === replacement))
            sessionStorage.setItem('key-version', secret === synthetic ? 'original' : 'updated')
          else if (action === 'delete') sessionStorage.removeItem('key-version')
          else throw Error('无法保存密钥')
          return null
        }
        if (cmd === 'start_assistant' && args.request) {
          const { taskId, projectId, sessionId, apiKey, localKey } = args.request
          if (apiKey !== '' || 'credentialToken' in args.request)
            throw Error('桌面端模型请求不应携带密钥或令牌')
          if (localKey !== undefined && localKey !== 'saved' && localKey !== 'legacy')
            throw Error('无效的本机密钥选项')
          sessionStorage.setItem('request-mode', localKey ?? 'anonymous')
          const value = localKey ? version(args.request, localKey === 'legacy') : null
          const text = value === 'original' ? '使用原密钥' : value === 'updated' ? '使用新密钥' : '匿名请求'
          const emit = (item: object) => args.onEvent!.onmessage({ taskId, projectId, sessionId, ...item })
          emit({ type: 'delta', text })
          emit({ type: 'done' })
          return
        }
        return invoke(cmd, args)
      }
    })
  }, { synthetic, replacement })
  await setupShortcut(page, { reloadWorkspace: true })
}

async function fillKey(page: Page) {
  await open(page)
  await page.getByLabel('仅连接本机模型').uncheck()
  await page.getByLabel('服务地址').fill('https://mock.invalid/v1')
  await page.getByLabel('模型', { exact: true }).fill('local-test')
  await key(page).fill(synthetic)
}

async function save(page: Page) {
  await button(page, '保存设置').click()
  await expect(dialog(page)).toHaveCount(0)
}

async function noSecrets(page: Page) {
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  const result = await page.evaluate(() => ({
    exposed: /fixture-only-vell|fixture-replacement-vell|discard-on-lock|credentialToken|apiKey/.test(
      JSON.stringify([sessionStorage, localStorage]),
    ),
    early: sessionStorage.getItem('premature-access'),
  }))
  expect(result).toEqual({ exposed: false, early: null })
}

async function restart(page: Page) {
  await noSecrets(page)
  await page.reload()
}

test('在输入框切换模型时只使用目标配置在本机保存的密钥', async ({ page }) => {
  await setup(page)
  await fillKey(page)
  await save(page)
  await open(page)
  await page.getByLabel('模型', { exact: true }).fill('anonymous')
  await save(page)
  const picker = page.getByRole('combobox', { name: '切换模型' })
  await picker.selectOption({ label: 'local-test' })
  await send(page, '使用已保存的密钥')
  await expect(page.locator('.exchange').last()).toContainText('使用原密钥')
  await picker.selectOption({ label: 'anonymous' })
  await send(page, '匿名发送')
  await expect(page.locator('.exchange').last()).toContainText('匿名请求')
  await noSecrets(page)
})

test('保存设置后重启即可提问，修改和清空密钥仅在保存后生效', async ({ page }) => {
  await setup(page)
  await fillKey(page)
  await expect(dialog(page).getByText(/记住密钥|使用已存密钥|删除已存密钥|钥匙串/)).toHaveCount(0)
  await button(page, '取消').click()
  expect(await page.evaluate(() => sessionStorage.getItem('key-version'))).toBeNull()
  await fillKey(page)
  await save(page)
  await restart(page)
  await send(page, '重启后第一次提问')
  await expect(page.getByText('使用原密钥', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('request-mode'))).toBe('saved')
  await open(page)
  await expect(key(page)).toHaveAttribute('type', 'password')
  await expect(key(page)).toHaveValue(synthetic)
  await key(page).fill(replacement)
  await button(page, '取消').click()
  await open(page)
  await expect(key(page)).toHaveValue(synthetic)
  await key(page).fill(replacement)
  await save(page)
  await restart(page)
  await send(page, '修改后第一次提问')
  await expect(page.getByText('使用新密钥', { exact: true })).toBeVisible()
  await open(page)
  await expect(key(page)).toHaveValue(replacement)
  await key(page).clear()
  await save(page)
  await restart(page)
  await send(page, '清空后第一次提问')
  await expect(page.getByText('匿名请求', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('request-mode'))).toBe('anonymous')
  await open(page)
  await expect(key(page)).toHaveValue('')
})

for (const [theme, name] of [
  ['light', '亮色'],
  ['dark', '暗色'],
]) {
  test(name + '窄窗口支持鼠标和键盘切换密钥明文，重开默认隐藏', async ({ page, browserName }) => {
    await setup(page)
    await button(page, name).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await fillKey(page)
    await save(page)
    await open(page)
    await page.setViewportSize({ width: 460, height: 640 })
    await expect(key(page)).toHaveValue(synthetic)
    await expect(key(page)).toHaveAttribute('type', 'password')
    const show = button(page, '显示 API 密钥')
    const hide = button(page, '隐藏 API 密钥')
    await show.click()
    await expect(key(page)).toHaveAttribute('type', 'text')
    await expect(key(page)).toHaveValue(synthetic)
    await hide.click()
    await expect(key(page)).toHaveAttribute('type', 'password')
    await key(page).focus()
    await expect(key(page)).toHaveCSS('outline-style', 'none')
    await expect(key(page)).toHaveCSS('box-shadow', 'none')
    // macOS WebKit includes buttons when navigating with Option+Tab.
    const includeButtons = process.platform === 'darwin' && browserName === 'webkit'
    await page.keyboard.press(includeButtons ? 'Alt+Tab' : 'Tab')
    await expect(show).toBeFocused()
    await page.keyboard.press('Space')
    await expect(key(page)).toHaveAttribute('type', 'text')
    await expect(hide).toBeInViewport()
    expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('#left').getByRole('button', { name: '设置', exact: true })).toBeVisible()
    await open(page)
    await expect(key(page)).toHaveValue(synthetic)
    await expect(key(page)).toHaveAttribute('type', 'password')
  })
}

test('锁定后丢弃未保存的明文，解锁和冷启动后可直接发送', async ({ page }) => {
  await setup(page)
  await fillKey(page)
  await save(page)
  await button(page, '设置').click()
  await button(page, '隐私').click()
  await button(page, '启用应用锁').click()
  await expect(button(page, '关闭应用锁')).toBeEnabled()
  await page.keyboard.press('Escape')
  await open(page)
  await expect(key(page)).toHaveValue(synthetic)
  await button(page, '显示 API 密钥').click()
  await key(page).fill('discard-on-lock')
  await page.keyboard.press('Control+Shift+l')
  const locked = page.getByRole('dialog', { name: 'Vell 已锁定' })
  await expect(locked).toBeVisible()
  await expect(dialog(page)).toHaveCount(0)
  await button(page, '解锁工作区').click()
  await send(page, '解锁后第一次提问')
  await expect(page.getByText('使用原密钥', { exact: true })).toBeVisible()
  await open(page)
  await expect(key(page)).toHaveValue(synthetic)
  await expect(key(page)).toHaveAttribute('type', 'password')
  await button(page, '取消').click()
  await restart(page)
  await expect(locked).toBeVisible()
  await button(page, '解锁工作区').click()
  await send(page, '冷启动解锁')
  await expect(page.getByText('使用原密钥', { exact: true })).toHaveCount(2)
  await noSecrets(page)
})

test('密钥按接口、地址和模型分别加载，切回原配置后可直接使用', async ({ page }) => {
  await setup(page)
  await fillKey(page)
  await save(page)
  await open(page)
  await expect(key(page)).toHaveValue(synthetic)
  await button(page, '显示 API 密钥').click()
  const model = page.getByLabel('模型', { exact: true })
  await model.fill('other-model')
  await expect(key(page)).toHaveValue('')
  await expect(key(page)).toHaveAttribute('type', 'password')
  await save(page)
  await restart(page)
  await send(page, '匿名接口')
  await expect(page.getByText('匿名请求', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('request-mode'))).toBe('anonymous')
  await open(page)
  await button(page, '配置历史').click()
  await button(page, '载入配置 local-test').click()
  await expect(key(page)).toHaveValue(synthetic)
  const address = page.getByLabel('服务地址')
  await address.fill('https://mock.invalid/v2')
  await expect(key(page)).toHaveValue('')
  await address.fill('https://mock.invalid/v1')
  await expect(key(page)).toHaveValue(synthetic)
  const provider = page.getByLabel('接口', { exact: true })
  await provider.selectOption('responses')
  await expect(key(page)).toHaveValue('')
  await provider.selectOption('openai')
  await expect(key(page)).toHaveValue(synthetic)
  await save(page)
  await send(page, '切回已保存的配置')
  await expect(page.getByText('使用原密钥', { exact: true })).toBeVisible()
  await noSecrets(page)
})

test('已保存的密钥缺失时提示重新填写，保存后可再次使用', async ({ page }) => {
  await setup(page)
  await fillKey(page)
  await save(page)
  await noSecrets(page)
  await page.evaluate(() => sessionStorage.removeItem('key-version'))
  await open(page)
  await expect(dialog(page).getByRole('alert')).toContainText('本机密钥不存在')
  await expect(button(page, '保存设置')).toBeDisabled()
  await key(page).fill(replacement)
  await page.getByLabel('模型', { exact: true }).fill('local-test ')
  await expect(key(page)).toHaveValue(replacement)
  await save(page)
  await restart(page)
  await send(page, '恢复密钥后')
  await expect(page.getByText('使用新密钥', { exact: true })).toBeVisible()
})

test('旧版配置仅在需要时读取旧密钥，清空保存后不再重新导入', async ({ page }) => {
  await setup(page)
  await fillKey(page)
  await save(page)
  await noSecrets(page)
  await page.evaluate(() => {
    const saved = JSON.parse(sessionStorage.getItem('saved')!)
    sessionStorage.setItem('saved', JSON.stringify(saved, (k, v) => (k === 'useSavedKey' ? undefined : v)))
    sessionStorage.removeItem('key-version')
    sessionStorage.setItem('legacy-key', 'present')
  })
  await page.reload()
  await send(page, '旧版配置')
  await expect(page.getByText('使用原密钥', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('request-mode'))).toBe('legacy')
  await open(page)
  await expect(key(page)).toHaveValue(synthetic)
  await key(page).clear()
  await save(page)
  await restart(page)
  await send(page, '取消旧版密钥')
  await expect(page.getByText('匿名请求', { exact: true })).toBeVisible()
  await open(page)
  await expect(key(page)).toHaveValue('')
  expect(await page.evaluate(() => sessionStorage.getItem('key-version'))).toBeNull()
})
