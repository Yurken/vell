import type { CodeFile, CodeSnapshot } from '../../shared/model'

export const fileLimit = 128 * 1024
export const captureLimit = 1024 * 1024
export const projectLimit = 8 * captureLimit
export const filesPerCapture = 40
export type ListedFile = Pick<CodeFile, 'path' | 'sha256'> & { size: number }
export type Listing = {
  token: string
  files: ListedFile[]
  skipped: number
  truncated: boolean
}

const encoder = new TextEncoder()
const bytes = (text: string) => encoder.encode(text).byteLength
export function snapshotSize(snapshot: CodeSnapshot) {
  return snapshot.files.reduce((n, file) => n + bytes(file.text), 0)
}
export function fileSize(size: number) {
  return size < 1024 ? size + ' B' : Math.ceil(size / 1024) + ' KiB'
}
export const isLog = (path: string) => /\.(log|txt|csv|tsv)$/i.test(path)

// Untrusted backup paths never become executable markup or host paths. The host repeats all
// checks, including the digest and credential scan, before writing into a new directory.
const extension =
  /\.(py|pyi|r|jl|m|c|cc|cpp|h|hpp|cu|cuh|rs|go|java|kt|scala|cs|swift|js|jsx|ts|tsx|mjs|cjs|sql|lua|rb|sh|bash|zsh|pl|f|f90|toml|ini|cfg|conf|yaml|yml|json|jsonl|xml|csv|tsv|log|txt|md|tex|bib)$/i
const reserved = /^(?:aux|nul|prn|con|(?:lpt|com)[0-9¹²³]) *(?:\.|$)/i
const sensitive =
  /(?:credential|private[_. -]?key|api[_. -]?key|access[_. -]?key|password|passwd|secret|token(?:s)?[_. -]|cookie|id_rsa|id_ed25519|ssh_key|auth[_. -]|keychain|(?:^|[_. -])(?:keys?|env|netrc|kubeconfig|cert|pem)[_. -]|密钥|密码|凭据)/i
const excluded = new Set([
  'node_modules',
  'target',
  'vendor',
  'dist',
  'build',
  'out',
  'coverage',
  '__pycache__',
  'venv',
  'env',
  'cache',
  'secrets',
  'keys',
  'auth',
  'tokens',
  'token',
  'ssh',
  'aws',
  'gcloud',
  'azure',
  'credentials',
  'private',
  'site-packages',
])
export function validPath(path: string) {
  const parts = path.split('/')
  return (
    bytes(path) <= 240 &&
    parts.length <= 10 &&
    extension.test(path) &&
    parts.every(
      (part) =>
        !!part &&
        bytes(part) <= 120 &&
        !part.startsWith('.') &&
        !part.endsWith('.') &&
        part.trim() === part &&
        /^[\p{L}\p{M}\p{N}_@+(). -]+$/u.test(part) &&
        !reserved.test(part) &&
        !sensitive.test(part) &&
        !excluded.has(part.toLowerCase()),
    )
  )
}
function plainText(text: string) {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if ((c < 32 && ![9, 10, 13].includes(c)) || c === 127 || c === 0xfffd) return false
  }
  return true
}

export function validSnapshots(value: unknown): value is CodeSnapshot[] {
  if (!Array.isArray(value)) return false
  const ids = new Set<string>()
  let total = 0
  for (const snapshot of value as CodeSnapshot[]) {
    if (
      !snapshot ||
      typeof snapshot.id !== 'string' ||
      !snapshot.id ||
      ids.has(snapshot.id) ||
      typeof snapshot.name !== 'string' ||
      !snapshot.name.trim() ||
      snapshot.name.length > 100 ||
      !Number.isSafeInteger(snapshot.created) ||
      !Array.isArray(snapshot.files) ||
      !snapshot.files.length ||
      snapshot.files.length > filesPerCapture
    )
      return false
    ids.add(snapshot.id)
    const paths = new Set<string>()
    let size = 0
    for (const file of snapshot.files) {
      if (
        !file ||
        typeof file.path !== 'string' ||
        !validPath(file.path) ||
        typeof file.sha256 !== 'string' ||
        !/^[0-9a-f]{64}$/.test(file.sha256) ||
        typeof file.text !== 'string' ||
        file.text.length > fileLimit ||
        !plainText(file.text)
      )
        return false
      const length = bytes(file.text)
      const path = file.path.normalize().toLowerCase()
      if (length > fileLimit || paths.has(path)) return false
      paths.add(path)
      size += length
    }
    total += size
    if (size > captureLimit || total > projectLimit) return false
  }
  return true
}

export function compareFiles(snapshot: CodeSnapshot, baseline?: CodeSnapshot) {
  const current = new Map(snapshot.files.map((f) => [f.path, f]))
  const previous = new Map(baseline?.files.map((f) => [f.path, f]))
  return Array.from(new Set([...current.keys(), ...previous.keys()]))
    .sort()
    .map((path) => {
      const file = current.get(path),
        before = previous.get(path)
      const status = !baseline
        ? ''
        : !before
          ? '新增'
          : !file
            ? '删除'
            : file.text !== before.text
              ? '修改'
              : '相同'
      return { path, file, before, status }
    })
}
