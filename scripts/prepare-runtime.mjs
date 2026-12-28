import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// From https://nodejs.org/dist/v24.16.0/SHASUMS256.txt
const version = 'v24.16.0'
const sums = {
  'darwin-arm64': '39189dab4eeb15706c424af0ac08a3044c9e48f7db12a7d77f6b7aafc7dd5df6',
  'darwin-x64': '298b4c7b3cb80765c8703e42b90324a4ece3b6634947b89e769c3c980ab55185',
  'win-x64': 'edaca9bd58ec8e92037dac4e877d52f6b8f430b81c18b57e264b4e2fb111cd56',
  'win-arm64': '14834611d4c6b3c06054e7007732b90474c16e0b32f395e05b55a571ef71c6d2',
}
const win = process.platform === 'win32'
const os = win ? 'win' : process.platform
const arch =
  process.env.TAURI_ENV_ARCH === 'aarch64'
    ? 'arm64'
    : process.env.TAURI_ENV_ARCH === 'x86_64'
      ? 'x64'
      : process.arch
const target = os + '-' + arch
if (!Object.hasOwn(sums, target)) throw Error('Unsupported desktop platform: ' + target)
const root = fileURLToPath(new URL('..', import.meta.url))
const cache = path.join(root, 'node_modules/.cache/vell')
const out = path.join(root, 'src-tauri/runtime')
const name = 'node-' + version + '-' + target
const archive = name + (win ? '.zip' : '.tar.gz')
const archivePath = path.join(cache, archive)
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
await mkdir(cache, { recursive: true })
await mkdir(out, { recursive: true })
const cached = await readFile(archivePath).catch(() => null)
if (!cached || digest(cached) !== sums[target]) {
  const url = 'https://nodejs.org/dist/' + version + '/' + archive
  const data = execFileSync(
    win ? 'curl.exe' : 'curl',
    ['-fsSL', '--proto', '=https', '--retry', '2', '--max-time', '240', url],
    { maxBuffer: 100 * 1024 ** 2 },
  )
  if (digest(data) !== sums[target]) throw Error('Node archive failed checksum verification')
  await writeFile(archivePath, data)
}
const file = win ? 'node.exe' : 'bin/node'
execFileSync('tar', ['-xf', archivePath, '-C', cache, name + '/' + file, name + '/LICENSE'])
await copyFile(path.join(cache, name, file), path.join(out, path.basename(file)))
if (!win) await chmod(path.join(out, 'node'), 0o755)
await copyFile(path.join(cache, name, 'LICENSE'), path.join(out, 'LICENSE.node'))
await copyFile(path.join(root, 'runtime/dist/vell.mjs'), path.join(out, 'vell.mjs'))
const notices = [
  'runtime/vendor/dsh/LICENSE',
  'runtime/vendor/dsh/vendor/cordis/LICENSE',
  'runtime/vendor/dsh/vendor/cosmokit/LICENSE',
  'runtime/vendor/dsh/vendor/schemastery/LICENSE',
  'runtime/node_modules/zod/LICENSE',
  'node_modules/react/LICENSE',
  'node_modules/fflate/LICENSE',
  'node_modules/pptxgenjs/LICENSE',
  'node_modules/react-dom/LICENSE',
  'node_modules/lucide-react/LICENSE',
  'node_modules/@tauri-apps/api/LICENSE_MIT',
  'node_modules/@tauri-apps/plugin-dialog/LICENSE.spdx',
  'node_modules/pdfjs-dist/LICENSE',
]
const licenses = await Promise.all(
  notices.map(async (file) => file + '\n\n' + (await readFile(path.join(root, file), 'utf8'))),
)
await writeFile(path.join(out, 'THIRD_PARTY_LICENSES.txt'), licenses.join('\n\n'))
console.log('Vell runtime ready:', version, target)
