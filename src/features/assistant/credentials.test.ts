import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { credentialRequest, localCredential, syncCredentialLock } from './credentials'
import { cleanSettings, type Config } from './profiles'

const bridge = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: bridge }))
const config: Config = {
  provider: 'openai',
  baseUrl: 'https://service.invalid/v1',
  model: 'test-model',
  offline: false,
  tools: true,
}
const secret = 'sample-fixture-only'
const endpoint = { provider: config.provider, baseUrl: config.baseUrl, model: config.model }

beforeEach(() => {
  bridge.mockReset().mockResolvedValue(null)
})
afterEach(() => {
  vi.unstubAllGlobals()
  syncCredentialLock(Promise.resolve())
})

it('设置只读写指定配置，密钥不进入工作区和助手请求', async () => {
  await localCredential('store', config, secret)
  expect(bridge).toHaveBeenCalledWith('model_credential', {
    action: 'store', endpoint: { ...endpoint, legacy: false }, secret,
  })
  bridge.mockResolvedValueOnce(secret)
  await expect(localCredential('load', config, undefined, true)).resolves.toBe(secret)
  expect(bridge).toHaveBeenLastCalledWith('model_credential', {
    action: 'load', endpoint: { ...endpoint, legacy: true },
  })
  const saved = { ...config, useSavedKey: true, apiKey: secret }
  expect(JSON.stringify(cleanSettings(saved))).not.toContain(secret)
  await expect(credentialRequest(saved, secret)).resolves.toEqual({ apiKey: '', localKey: 'saved' })
  await localCredential('delete', config)
  expect(bridge).toHaveBeenLastCalledWith('model_credential', {
    action: 'delete', endpoint: { ...endpoint, legacy: false },
  })
})

it('只有旧配置尝试迁移，匿名服务不查询密钥', async () => {
  await expect(credentialRequest(config, '')).resolves.toEqual({ apiKey: '', localKey: 'legacy' })
  await expect(credentialRequest({ ...config, useSavedKey: false }, '')).resolves.toEqual({ apiKey: '' })
  expect(bridge).not.toHaveBeenCalled()
})

it('不显示桥接层返回的请求参数', async () => {
  bridge.mockRejectedValueOnce('bridge failed ' + secret)
  await expect(localCredential('store', config, secret)).rejects.toThrow('本机密钥操作未完成，请检查本机存储权限。')
})

it('等待原生解锁，锁定后不再发出已排队的请求', async () => {
  let unlock!: () => void
  syncCredentialLock(new Promise<void>((resolve) => {
    unlock = resolve
  }))
  const pending = localCredential('load', config)
  expect(bridge).not.toHaveBeenCalled()
  syncCredentialLock(Promise.resolve())
  unlock()
  await expect(pending).rejects.toThrow('解锁')
  vi.stubGlobal('document', { documentElement: { dataset: { vellLocked: 'true' } } })
  await expect(localCredential('store', config, secret)).rejects.toThrow('解锁')
  await expect(credentialRequest(config, secret)).rejects.toThrow('解锁')
  expect(bridge).not.toHaveBeenCalled()
})
