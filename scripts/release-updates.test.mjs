import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { signUpdates } from './release-updates.mjs'
import { isEarlier, macUpdateBase, makeDelta } from './prepare-deltas.mjs'

test('macOS deltas use only the main executable from the full updater archive', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vell-mac-base-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const bin = join(dir, 'Vell.app/Contents/MacOS')
  mkdirSync(bin, { recursive: true })
  const bytes = randomBytes(1024)
  writeFileSync(join(bin, 'vell'), bytes)
  writeFileSync(join(dir, 'vell'), 'unrelated')
  const archive = join(dir, 'Vell-macOS-arm64.app.tar.gz')
  execFileSync('tar', ['-czf', archive, '-C', dir, 'vell'])
  assert.throws(() => macUpdateBase(archive))
  execFileSync('tar', ['-czf', archive, '-C', dir, 'vell', 'Vell.app'])
  assert.deepEqual(macUpdateBase(archive), bytes)
})

test('delta sources must be earlier stable releases', () => {
  assert.equal(isEarlier('v1.2.9', 'v1.2.10'), true)
  for (const prev of ['v1.2.3-rc', 'v2.0.0', 'v1.2.3', '1.2.2', 'v1.2.2/other'])
    assert.equal(isEarlier(prev, 'v1.2.3'), false)
})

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
  const base = randomBytes(128 * 1024)
  const target = Buffer.concat([Buffer.from('next'), base])
  for (const name of Object.values(names)) writeFileSync(join(dir, name), target)
  const patch = makeDelta(dir, 'v1.2.2', 'v1.2.3', 'windows-x86_64', base, target, target.length)
  assert.ok(patch)
  assert.equal(makeDelta(dir, 'v1.2.2', 'v1.2.3', 'darwin-aarch64', base, randomBytes(base.length), base.length), null)
  assert.throws(() => signUpdates(dir, 'v1.2.3', publicKey, { ...env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: 'wrong' }))
  assert.equal(signUpdates(dir, 'v1.2.3', publicKey, env), true)
  const file = readFileSync(join(dir, 'latest.json'), 'utf8')
  assert(!file.includes(env.TAURI_SIGNING_PRIVATE_KEY))
  assert(!file.includes(password))
  const manifest = JSON.parse(file)
  assert.equal(manifest.version, '1.2.3')
  for (const [platform, name] of Object.entries(names)) {
    const asset = manifest.platforms[platform]
    assert.equal(asset.size, target.length)
    assert.equal(asset.url, 'https://github.com/Yurken/vell/releases/download/v1.2.3/' + name)
    const signed = Buffer.from(asset.signature, 'base64').toString()
    assert(signed.includes('file:' + name + '\tversion:1.2.3'))
  }
  assert.deepEqual(manifest.platforms['darwin-aarch64'].deltas, [])
  const [delta] = manifest.platforms['windows-x86_64'].deltas
  assert.equal(delta.from, '1.2.2')
  assert.equal(delta.baseSha256, createHash('sha256').update(base).digest('hex'))
  assert.equal(delta.url, 'https://github.com/Yurken/vell/releases/download/v1.2.3/' + patch)
  assert.equal(delta.size, readFileSync(join(dir, patch)).length)
  assert.ok(delta.size < target.length / 10)
  assert.ok(Buffer.from(delta.signature, 'base64').toString().includes('file:' + patch + '\tversion:1.2.3'))
})
