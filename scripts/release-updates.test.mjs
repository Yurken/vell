import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { signUpdates } from './release-updates.mjs'

test('manual releases still work without signing keys, partial configuration fails closed', () => {
  assert.equal(signUpdates('.', 'v1.2.3', '', {}), false)
  assert.throws(() => signUpdates('.', 'v1.2.3-rc.1', '', {}))
  assert.throws(() => signUpdates('.', 'v1.2.3', 'public', {}))
  assert.throws(() => signUpdates('.', 'v1.2.3', '', { TAURI_SIGNING_PRIVATE_KEY: 'secret' }))
})

test('the Tauri CLI binds both updates to the tag and the public key in the build', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vell-update-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
  const key = join(dir, 'test.key')
  const password = 'disposable-test-key'
  execFileSync(process.execPath, [cli, 'signer', 'generate', '--ci', '-p', password, '-w', key], { stdio: 'ignore' })
  const publicKey = readFileSync(key + '.pub', 'utf8').trim()
  const env = {
    ...process.env,
    TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, 'utf8').trim(),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password,
  }
  const names = {
    'darwin-aarch64': 'Vell-v1.2.3-macOS-arm64.app.tar.gz',
    'windows-x86_64': 'Vell-v1.2.3-Windows-x64-compact-setup.exe',
  }
  for (const name of Object.values(names)) writeFileSync(join(dir, name), name)
  assert.throws(() => signUpdates(dir, 'v1.2.3', publicKey, { ...env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: 'wrong' }))
  assert.equal(signUpdates(dir, 'v1.2.3', publicKey, env), true)
  const file = readFileSync(join(dir, 'latest.json'), 'utf8')
  assert(!file.includes(env.TAURI_SIGNING_PRIVATE_KEY))
  assert(!file.includes(password))
  const manifest = JSON.parse(file)
  assert.equal(manifest.version, '1.2.3')
  for (const [platform, name] of Object.entries(names)) {
    const asset = manifest.platforms[platform]
    assert.equal(asset.url, 'https://github.com/Yurken/vell/releases/download/v1.2.3/' + name)
    const signed = Buffer.from(asset.signature, 'base64').toString()
    assert(signed.includes('file:' + name + '\tversion:1.2.3'))
  }
})
