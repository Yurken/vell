import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearSystemKey, credentialRequest, hasSystemKey, setSystemKey } from './credentials'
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
const token = 'session-only-token'
const endpoint = { provider: config.provider, baseUrl: config.baseUrl, model: config.model }

beforeEach(() => {
  bridge.mockReset().mockResolvedValue(token)
})
afterEach(() => {
  vi.unstubAllGlobals()
  clearSystemKey()
})

it('uses session keys by default, and neither workspace nor settings carry authorization', async () => {
  await setSystemKey('session', config, secret)
  expect(credentialRequest(config, secret)).toEqual({ apiKey: secret })
  expect(bridge).not.toHaveBeenCalled()
  await setSystemKey('store', config, secret)
  expect(bridge).toHaveBeenCalledWith('model_credential', { action: 'store', endpoint, secret })
  expect(credentialRequest(config, '')).toEqual({ apiKey: '', credentialToken: token })
  expect(credentialRequest(config, 'temporary')).toEqual({ apiKey: 'temporary' })
  expect(JSON.stringify(cleanSettings(config))).not.toMatch(/fixture|session-only|credential/i)
})

it('never transfers authorization to a different address, provider or model, even with the same origin', async () => {
  await setSystemKey('use', config, '')
  expect(bridge).toHaveBeenCalledWith('model_credential', { action: 'use', endpoint })
  for (const changed of [
    { model: 'other' },
    { provider: 'responses' as const },
    { baseUrl: config.baseUrl + '/' },
    { baseUrl: 'https://service.invalid/v2' },
  ]) {
    expect(credentialRequest({ ...config, ...changed }, '')).toEqual({ apiKey: '' })
  }
  await setSystemKey('session', config, '')
  expect(bridge).toHaveBeenLastCalledWith('model_credential', { action: 'revoke' })
  expect(credentialRequest(config, '')).toEqual({ apiKey: '' })
})

it('removes only the selected system key and never prints a failed bridge payload', async () => {
  await setSystemKey('use', config, '')
  bridge.mockRejectedValueOnce('invoke failed: ' + secret)
  await expect(setSystemKey('delete', config, '')).rejects.toThrow('请检查系统权限')
  expect(hasSystemKey(config)).toBe(true)
  bridge.mockResolvedValueOnce(null)
  await setSystemKey('delete', config, '')
  expect(bridge).toHaveBeenLastCalledWith('model_credential', { action: 'delete', endpoint })
  expect(hasSystemKey(config)).toBe(false)
})

it('invalidates requests pending at lock and rejects attempts to reuse credentials under the lock', async () => {
  const pending = setSystemKey('use', config, '')
  clearSystemKey()
  await expect(pending).rejects.toThrow('授权已结束')
  expect(hasSystemKey(config)).toBe(false)
  vi.stubGlobal('document', { documentElement: { dataset: { vellLocked: 'true' } } })
  await expect(setSystemKey('store', config, secret)).rejects.toThrow('解锁')
  expect(() => credentialRequest(config, secret)).toThrow('解锁')
  expect(bridge).toHaveBeenCalledTimes(1)
})
