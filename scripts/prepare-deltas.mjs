import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'

const maxBytes = 64 * 1024 * 1024
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export function isEarlier(previous, tag) {
  if (!stable.test(previous) || !stable.test(tag)) return false
  const current = tag.slice(1).split('.').map(BigInt)
  const old = previous.slice(1).split('.').map(BigInt)
  const i = old.findIndex((n, i) => n !== current[i])
  return i !== -1 && old[i] < current[i]
}

// Use the installed executable as a dictionary. No installer cache on the client.
// Sign the complete header and zstd frame together in the separate signing step.
export function makeDelta(dir, previous, tag, platform, base, target, fullSize) {
  if (!isEarlier(previous, tag) || !['darwin-aarch64', 'windows-x86_64'].includes(platform))
    throw Error('Invalid update versions or platform.')
  if (!base.length || !target.length || !Number.isSafeInteger(fullSize) || fullSize <= 0 ||
      Math.max(base.length, target.length, fullSize) > maxBytes)
    throw Error('Unexpected update size.')
  const work = mkdtempSync(join(tmpdir(), 'vell-patch-'))
  try {
    writeFileSync(join(work, 'base'), base)
    writeFileSync(join(work, 'target'), target)
    const run = (args) => execFileSync('zstd', ['-q', '--patch-from=base', ...args], {
      cwd: work, stdio: 'pipe', maxBuffer: maxBytes,
    })
    run(['-19', '--single-thread', 'target', '-o', 'patch'])
    const baseSha256 = sha256(base)
    const header = {
      format: 1, platform, from: previous.slice(1), to: tag.slice(1),
      baseSha256, size: target.length, sha256: sha256(target),
    }
    const delta = Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'), readFileSync(join(work, 'patch'))])
    if (delta.length * 10 > fullSize * 9) return null
    if (!run(['-d', 'patch', '-c']).equals(target)) throw Error('Delta round trip failed.')
    const name = `Vell-${tag}-${platform}-from-${previous}-${baseSha256.slice(0, 12)}.delta`
    writeFileSync(join(dir, name), delta)
    return name
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// The Linux release job cannot mount a DMG. Use the previous full update,
// which was packaged from the same signed Vell.app, without extracting to disk.
export function macUpdateBase(archive) {
  return execFileSync('tar', ['-xOzf', archive, 'Vell.app/Contents/MacOS/vell'], {
    maxBuffer: maxBytes, stdio: 'pipe',
  })
}

function prepare(dir, tag) {
  const gh = (...args) => execFileSync('gh', ['release', ...args], { encoding: 'utf8' })
  const { tagName: previous, assets } = JSON.parse(gh('view', '--json', 'tagName,assets'))
  if (!isEarlier(previous, tag) || !assets.some((a) => a.name === 'latest.json')) return
  const work = mkdtempSync(join(tmpdir(), 'vell-bases-'))
  try {
    const seen = new Set()
    const variants = ['macOS-arm64.app.tar.gz', 'Windows-x64-compact-setup.exe', 'Windows-x64-offline-setup.exe']
    for (const variant of variants) {
      const name = `Vell-${previous}-${variant}`
      const mac = variant.endsWith('.app.tar.gz')
      if (!assets.some((a) => a.name === name && a.size > 0 && a.size <= 512 * 1024 * 1024)) continue
      try {
        gh('download', previous, '--pattern', name, '--dir', work)
        // Read just one exact member to stdout. Never run a downloaded installer.
        const base = mac
          ? macUpdateBase(join(work, name))
          : execFileSync('7z', ['e', '-so', name, 'vell.exe'], { cwd: work, maxBuffer: maxBytes })
        const hash = sha256(base)
        if (seen.has(hash)) continue
        seen.add(hash)
        const full = join(dir, `Vell-${tag}-${mac ? 'macOS-arm64.app.tar.gz' : 'Windows-x64-compact-setup.exe'}`)
        const target = mac
          ? gunzipSync(readFileSync(full), { maxOutputLength: maxBytes })
          : readFileSync('artifacts/Vell-Windows-delta-package/Vell-update.exe')
        const result = makeDelta(dir, previous, tag, mac ? 'darwin-aarch64' : 'windows-x86_64',
          base, target, statSync(full).size)
        console.log(name, result ? `→ ${result} (${statSync(join(dir, result)).size} bytes)` : '→ full package')
      } catch {
        console.warn(`::warning::No verified delta for ${name}. Using the full package.`)
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    prepare('release', process.env.GITHUB_REF_NAME)
  } catch {
    console.warn('::warning::Previous release unavailable. Using full packages.')
  }
}
