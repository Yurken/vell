import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Only notices go into the resource directory. Never ship a cached development runtime.
const root = fileURLToPath(new URL('..', import.meta.url))
const fromD3 = createRequire(import.meta.resolve('d3-array'))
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
  'node_modules/d3-array/LICENSE',
  'node_modules/pptxgenjs/LICENSE',
  'node_modules/react-dom/LICENSE',
  'node_modules/lucide-react/LICENSE',
  'node_modules/mind-elixir/LICENSE',
  'node_modules/roughjs/LICENSE',
  // The export plugin declares MIT in package.json but ships no license file.
  'scripts/licenses/mind-elixir-export-mindmap.txt',
  'scripts/licenses/zstd.txt',
  'node_modules/@tauri-apps/api/LICENSE_MIT',
  'node_modules/@tauri-apps/plugin-dialog/LICENSE.spdx',
  'node_modules/pdfjs-dist/LICENSE',
]
const licenses = await Promise.all(
  notices.map(async (file) => file + '\n\n' + (await readFile(path.join(root, file), 'utf8'))),
)
const internmap = path.resolve(path.dirname(fromD3.resolve('internmap')), '..', 'LICENSE')
licenses.push('internmap/LICENSE\n\n' + (await readFile(internmap, 'utf8')))
// Resolve the editor's libraries from their importers so pnpm's nested
// dependencies and shared copies are both covered.
const editorPackages = new Set()
async function addEditorLicense(name, from) {
  const entry = from.resolve(name)
  if (editorPackages.has(entry)) return
  editorPackages.add(entry)
  const location = path.dirname(entry)
  const dir = path.basename(location) === 'dist' ? path.dirname(location) : location
  const metadata = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))
  licenses.push(name + '/LICENSE\n\n' + (await readFile(path.join(dir, 'LICENSE'), 'utf8')))
  for (const dependency of Object.keys(metadata.dependencies ?? {}))
    await addEditorLicense(dependency, createRequire(entry))
}
for (const name of ['@lezer/markdown', '@codemirror/commands', '@codemirror/language'])
  await addEditorLicense(name, createRequire(import.meta.url))
await writeFile(path.join(out, 'THIRD_PARTY_LICENSES.txt'), licenses.join('\n\n'))
