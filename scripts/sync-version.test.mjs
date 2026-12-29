import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, copyFile, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('check is read-only and sync changes only the Vell package, including on CRLF', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'vell-version-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'scripts'))
  await mkdir(join(root, 'src-tauri'))
  const script = join(root, 'scripts', 'sync-version.mjs')
  await copyFile(new URL('./sync-version.mjs', import.meta.url), script)
  const run = (mode) => spawnSync(process.execPath, [script, mode], { cwd: root, encoding: 'utf8' }).status
  const files = {
    'Cargo.toml': '[package]\r\nname = "vell"\r\nversion = "1.0.0"\r\n',
    'Cargo.lock':
      '[[package]]\nname = "other"\nversion = "1.0.0"\n\n[[package]]\nname = "vell"\nversion = "1.0.0"\n',
    'tauri.conf.json': '{\n  "version": "1.0.0"\n}\n',
  }
  for (const [name, original] of Object.entries(files))
    await writeFile(join(root, 'src-tauri', name), original)
  const source = join(root, 'package.json')
  await writeFile(source, JSON.stringify({ name: 'vell', version: '1.2.3' }))
  assert.equal(run('--check'), 1)
  const check = async (version) => {
    for (const [name, original] of Object.entries(files)) {
      const pos = original.lastIndexOf('1.0.0')
      assert.equal(
        await readFile(join(root, 'src-tauri', name), 'utf8'),
        original.slice(0, pos) + version + original.slice(pos + 5),
      )
    }
  }
  await check('1.0.0')
  assert.equal(run('--write'), 0)
  assert.equal(run('--check'), 0)
  await check('1.2.3')
  await writeFile(source, JSON.stringify({ name: 'vell', version: 'bad' }))
  assert.equal(run('--write'), 1)
  await check('1.2.3')
})
