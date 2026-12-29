import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Only notices go into the resource directory. Never ship a cached development runtime.
const root = fileURLToPath(new URL('..', import.meta.url))
const out = path.join(root, 'src-tauri/notices')
await mkdir(out, { recursive: true })
const notices = [
  'runtime/vendor/dsh/LICENSE',
  'runtime/vendor/dsh/vendor/cordis/LICENSE',
  'runtime/vendor/dsh/vendor/cosmokit/LICENSE',
  'runtime/vendor/dsh/vendor/schemastery/LICENSE',
  'node_modules/katex/LICENSE',
  'node_modules/parse5/LICENSE',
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
