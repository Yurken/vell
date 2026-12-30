export const maxZip = 256 * 1024 ** 2
export const maxPart = 128 * 1024 ** 2
export const maxFiles = 4096
export const maxList = 2 * 1024 ** 2
export const checksums = 'SHA256SUMS'
export const required = ['README.md', '研究计划.md', '文献.json', '候选书目.json', '实验.json']

export const tooLarge = '资料包或展开内容超过 256 MiB，或单个文件超过 128 MiB。'
export const tooMany = '资料包最多包含 4,096 个文件。'
export const unsafePath = '资料包包含不安全、重复或冲突的文件路径。'
export const unsupported = '无法读取此 ZIP 结构。请选择由 Vell 导出的原始资料包。'
export const malformed = 'SHA256SUMS 清单缺失必要条目或格式不符。'

const reserved = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu
const invalid = /[\\:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069\ufeff]/u
const encoder = new TextEncoder()
const draftSource =
  /^Drafts\/[1-9]\d*-[^/]+\/(?:(?:[^/]+\/){0,2}[^/]+\.(?:tex|bib|sty|cls|bst|bbl)|figures\/[1-9]\d*-[1-9]\d*\.png)$/iu

// Never resolve a pathname. Refuse aliases before comparing archive entries
// with the manifest, including canonical Unicode and case collisions.
export function pathKey(path: string) {
  const parts = path.split('/')
  if (
    (parts.length > 3 && !draftSource.test(path)) ||
    invalid.test(path) ||
    parts.some(
      (part) =>
        !part ||
        part.startsWith('.') ||
        /[. ]$/u.test(part) ||
        reserved.test(part) ||
        encoder.encode(part).length > 255,
    )
  )
    throw Error(unsafePath)
  return path.normalize('NFC').toLowerCase()
}

export function checkPaths(paths: string[]) {
  const occupied = new Set(paths.map(pathKey))
  if (occupied.size !== paths.length) throw Error(unsafePath)
  for (const key of occupied) {
    for (let i = key.indexOf('/'); i >= 0; i = key.indexOf('/', i + 1)) {
      if (occupied.has(key.slice(0, i))) throw Error(unsafePath)
    }
  }
}

export async function sha256(bytes: Uint8Array) {
  const data =
    bytes.buffer instanceof ArrayBuffer ? (bytes as Uint8Array<ArrayBuffer>) : new Uint8Array(bytes)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('')
}

function known(path: string) {
  return (
    required.includes(path) ||
    draftSource.test(path) ||
    path === '文献归类.json' ||
    /^(?:Papers\/[1-9]\d*-[^/]+\.pdf|Notes\/[1-9]\d*-[^/]+\.md|Drafts\/[1-9]\d*-[^/]+\.(?:tex|md|bib)|Drafts\/[1-9]\d*-[^/]+-出处\.json|Drafts\/figures\/[1-9]\d*-[1-9]\d*\.png)$/u.test(
      path,
    )
  )
}

// Standard SHA256SUMS text: one lowercase digest, two spaces, relative path.
// The list covers README and every payload, never itself.
export function readList(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > maxList) throw Error(malformed)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw Error(malformed)
  }
  const entries = new Map<string, string>()
  for (const line of text.replace(/\r?\n$/u, '').split(/\r?\n/u, maxFiles)) {
    const match = /^([0-9a-f]{64}) {2}(.+)$/u.exec(line)
    if (!match || !known(match[2]) || entries.has(match[2])) throw Error(malformed)
    entries.set(match[2], match[1])
    if (entries.size >= maxFiles) throw Error(tooMany)
  }
  if (!required.every((file) => entries.has(file))) throw Error(malformed)
  checkPaths([...entries.keys()])
  return entries
}
