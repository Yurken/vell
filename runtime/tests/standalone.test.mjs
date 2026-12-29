import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

test('runtime starts with no access to a workspace or external commands', async t => {
  const native = process.env.VELL_NATIVE_TEST_BIN
  const dist = fileURLToPath(new URL('../dist/', import.meta.url))
  const resources = await mkdtemp(join(tmpdir(), 'Vell Resources-'))
  t.after(() => rm(resources, { recursive: true, force: true }))
  const cwd = join(resources, 'runtime')
  await mkdir(cwd)
  if (!native) await copyFile(join(dist, 'vell.mjs'), join(cwd, 'vell.mjs'))
  const output = execFileSync(native || process.execPath, native ? [] : ['--permission', '--allow-fs-read=' + cwd, 'vell.mjs'], {
    cwd, input: '', encoding: 'utf8', timeout: 5000,
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
  })
  assert.deepEqual(JSON.parse(output), { v: 1, type: 'ready', tools: ['read_page', 'read_selected_pages', 'propose_draft', 'search_selected_papers', 'read_selected_page', 'inspect_selected_runs', 'propose_matrix_patch'] })
})
