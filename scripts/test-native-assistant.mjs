// The example has no OS credential access and permits loopback test models only.
// Use Cargo's reported path, including on Windows and custom target directories.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const output = execFileSync(
  'cargo',
  [
    'build',
    '--manifest-path',
    'src-tauri/Cargo.toml',
    '--locked',
    '--example',
    'assistant_contract',
    '--message-format=json-render-diagnostics',
  ],
  { cwd: root, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
)
const binary = output
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
  .find((event) => event.target?.name === 'assistant_contract' && event.executable)?.executable
if (!binary) throw Error('Cargo did not produce the assistant test adapter.')
const tests = readdirSync(new URL('../runtime/tests/', import.meta.url))
  .filter((file) =>
    process.argv.includes('--compare') ? file === 'compare.mjs' : file.endsWith('.test.mjs'),
  )
  .map((file) => 'runtime/tests/' + file)
if (!tests.length) throw Error('No assistant tests were found.')
execFileSync(process.execPath, ['--test', ...tests], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, VELL_NATIVE_TEST_BIN: binary },
})
