import { test, expect, type Page } from '@playwright/test'
import { send, setup, transport } from './assistantFixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const open = (page: Page) => button(page, '模型设置').click()
const save = (page: Page) => button(page, '保存设置').click()
const key = (page: Page) => page.getByLabel('API 密钥', { exact: true })
const remembered = (page: Page) => page.getByLabel('使用已存密钥', { exact: true })
const synthetic = 'fixture-only-vell'

// The mock only stores presence, never a password or grant. It is installed
// after browser storage initialization, on top of the offline assistant mock.
async function mockVault(page: Page) {
  await page.evaluate((fake) => {
    type Args = {
      action?: string
      endpoint?: { model: string; provider: string; baseUrl: string }
      secret?: string
      request?: Record<string, unknown>
    }
    const runtime = (
      window as unknown as {
        __TAURI_INTERNALS__: { invoke: (command: string, args: Args) => Promise<unknown> }
      }
    ).__TAURI_INTERNALS__
    const invoke = runtime.invoke.bind(runtime)
    const grant = 'fixture-grant'
    runtime.invoke = async (command, args) => {
      if (command === 'model_credential') {
        const { action, secret, endpoint } = args
        if (action === 'revoke') return null
        if (
          !endpoint ||
          endpoint.model !== 'local-test' ||
          endpoint.provider !== 'openai' ||
          endpoint.baseUrl !== 'http://127.0.0.1:11434/v1'
        )
          throw Error('错误配置')
        if (action === 'store' && secret === fake) sessionStorage.setItem('mock-key-present', 'yes')
        else if (action === 'delete' && !secret) {
          sessionStorage.removeItem('mock-key-present')
          return null
        } else if (action !== 'use' || secret || !sessionStorage.getItem('mock-key-present'))
          throw '系统密钥不存在，请先为当前配置保存密钥。'
        return grant
      }
      if (command === 'start_assistant' && args.request) {
        const { apiKey, credentialToken, ...request } = args.request
        if (apiKey) throw Error('已存密钥不应经请求传回')
        sessionStorage.setItem('mock-authorized', credentialToken === grant ? 'yes' : 'no')
        return invoke(command, { ...args, request })
      }
      return invoke(command, args)
    }
  }, synthetic)
}

async function noSecrets(page: Page) {
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  const exposed = await page.evaluate(
    () =>
      new Promise<boolean>((resolve, reject) => {
        const db = indexedDB.open('vell-local')
        db.onsuccess = () => {
          const query = db.result.transaction('state').objectStore('state').get('workspace')
          query.onsuccess = () => {
            db.result.close()
            resolve(/fixture-only-vell|fixture-grant|credentialToken|apiKey/.test(query.result.data))
          }
          query.onerror = () => reject(query.error)
        }
      }),
  )
  expect(exposed).toBe(false)
}

async function setupKey(page: Page) {
  await setup(page)
  await mockVault(page)
  await open(page)
  await key(page).fill(synthetic)
  const remember = page.getByLabel('在本机记住密钥', { exact: true })
  await expect(remember).not.toBeChecked()
  await remember.check()
}

test('系统密钥须主动保存，重启后明确授权，发送不用明文，删除可取消', async ({ page }) => {
  await setupKey(page)
  await save(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await noSecrets(page)
  await page.reload()
  await expect(button(page, '模型设置')).toBeVisible()
  await transport(page)
  await mockVault(page)
  await open(page)
  await expect(key(page)).toHaveValue('')
  await expect(remembered(page)).not.toBeChecked()
  await remembered(page).check()
  await save(page)
  await send(page, '验证本机存储')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('mock-authorized'))).toBe('yes')
  await expect(page.getByText('合成回复 1', { exact: true })).toBeVisible()
  await noSecrets(page)
  await open(page)
  await button(page, '删除已存密钥').click()
  await button(page, '取消').click()
  await open(page)
  await expect(remembered(page)).toBeChecked()
  await button(page, '删除已存密钥').click()
  await button(page, '删除密钥并保存设置').click()
  await open(page)
  await remembered(page).check()
  await save(page)
  await expect(page.getByRole('alert')).toContainText('系统密钥不存在')
})

test('取消保存、换模型、锁屏均不复用设置中的授权', async ({ page }) => {
  await setupKey(page)
  await button(page, '取消').click()
  expect(await page.evaluate(() => sessionStorage.getItem('mock-key-present'))).toBeNull()
  await open(page)
  await key(page).fill(synthetic)
  await page.getByLabel('在本机记住密钥').check()
  await save(page)
  await open(page)
  await expect(remembered(page)).toBeChecked()
  await page.getByLabel('模型', { exact: true }).fill('other-model')
  await expect(remembered(page)).not.toBeChecked()
  await page.getByLabel('模型', { exact: true }).fill('local-test')
  await expect(remembered(page)).not.toBeChecked()
  await button(page, '取消').click()
  await open(page)
  await expect(remembered(page)).toBeChecked()
  await key(page).fill('discard-on-lock')
  await page.evaluate(() => window.dispatchEvent(new Event('vell-cover')))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await open(page)
  await expect(key(page)).toHaveValue('')
  await expect(remembered(page)).not.toBeChecked()
})
