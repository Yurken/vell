import { strToU8, zipSync, type Zippable } from 'fflate'
import {
  checksums,
  checkPaths,
  maxFiles,
  maxList,
  maxPart,
  maxZip,
  sha256,
  tooLarge,
  tooMany,
  unsafePath,
} from './packageFormat'

export type PutFile = (path: string, value: string | Uint8Array, expected?: string) => void

// Draft-only ZIPs share the existing output layout. Only project archives
// include the human index and a checksum list covering the entire selection.
export function packageWriter() {
  const content: Zippable = Object.create(null)
  const originals = new Map<string, string>()
  let total = 0,
    count = 0
  const put: PutFile = (path, value, expected) => {
    if (Object.hasOwn(content, path)) throw Error(unsafePath)
    if (++count > maxFiles) throw Error(tooMany)
    const bytes = typeof value === 'string' ? strToU8(value) : value
    total += bytes.length
    if (total > maxZip || bytes.length > maxPart || (path === checksums && bytes.length > maxList))
      throw Error(tooLarge)
    if (expected !== undefined) originals.set(path, expected)
    content[path] = typeof value === 'string' ? bytes : [bytes, { level: 0 }]
  }

  async function finish(index?: string) {
    if (index !== undefined) {
      put('README.md', index)
      const names = Object.keys(content)
      checkPaths(names)
      const lines: string[] = []
      for (const path of names) {
        const entry = content[path]
        const bytes = Array.isArray(entry) ? entry[0] : entry
        if (!(bytes instanceof Uint8Array)) throw Error(unsafePath)
        const hash = await sha256(bytes)
        if (originals.has(path) && hash !== originals.get(path))
          throw Error('PDF 与导入时的原件不一致，请重新导入。')
        lines.push(hash + '  ' + path + '\n')
      }
      put(checksums, lines.join(''))
    }
    const zip = zipSync(content, { level: 1 })
    if (zip.length > maxZip) throw Error(tooLarge)
    return zip
  }
  return { put, finish }
}
