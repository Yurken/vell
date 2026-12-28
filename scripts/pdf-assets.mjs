import { cp, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('..', import.meta.url))
const dest = join(root, 'public/pdfjs')
await mkdir(dest, { recursive: true })
for (const file of ['cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE']) {
  await cp(join(root, 'node_modules/pdfjs-dist', file), join(dest, file), { recursive: true })
}
