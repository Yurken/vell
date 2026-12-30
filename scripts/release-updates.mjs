import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isEarlier } from './prepare-deltas.mjs'

const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
const base = 'https://github.com/Yurken/vell/releases/download'

// Fail the release on a mismatched signing identity. The desktop updater
// verifies the full signature and signed version before staging any package.
function keyId(encoded, size) {
  const [, payload] = Buffer.from(encoded, 'base64').toString('utf8').split(/\r?\n/)
  const bytes = Buffer.from(payload || '', 'base64')
  if (bytes.length !== size) throw Error('Invalid Tauri updater key or signature.')
  return bytes.subarray(2, 10)
}

export function signUpdates(dir, tag, publicKey, env) {
  if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag))
    throw Error('Expected a stable Vell release tag.')
  if (!publicKey && !env.TAURI_SIGNING_PRIVATE_KEY) return false
  if (!publicKey || !env.TAURI_SIGNING_PRIVATE_KEY)
    throw Error('Configure both VELL_UPDATER_PUBLIC_KEY and TAURI_SIGNING_PRIVATE_KEY.')
  const expected = keyId(publicKey, 42)
  const version = tag.slice(1)
  function sign(suffix) {
    const name = 'Vell-' + tag + '-' + suffix
    const file = join(dir, name)
    if (!statSync(file).size) throw Error('Empty update package.')
    execFileSync(process.execPath, [cli, 'signer', 'sign', '--app-version', version, file], {
      env,
      stdio: 'ignore',
    })
    const signature = readFileSync(file + '.sig', 'utf8').trim()
    if (!expected.equals(keyId(signature, 74))) throw Error('The updater key does not match the build.')
    return { url: base + '/' + tag + '/' + name, signature, size: statSync(file).size }
  }
  function platform(target, suffix) {
    const full = sign(suffix)
    const deltas = []
    const prefix = `Vell-${tag}-${target}-from-v`
    for (const name of readdirSync(dir).sort()) {
      if (!name.startsWith(prefix) || !name.endsWith('.delta')) continue
      const data = readFileSync(join(dir, name))
      const end = data.indexOf(10)
      if (end <= 0 || end > 1024) throw Error('Invalid patch metadata.')
      const { format, platform, from, to, baseSha256 } = JSON.parse(data.subarray(0, end))
      if (format !== 1 || platform !== target || to !== version || !isEarlier('v' + from, tag) ||
          !/^[a-f0-9]{64}$/.test(baseSha256) ||
          name !== prefix + from + '-' + baseSha256.slice(0, 12) + '.delta' || data.length * 10 > full.size * 9)
        throw Error('Unexpected update patch.')
      deltas.push({ from, baseSha256, ...sign(name.slice(('Vell-' + tag + '-').length)) })
    }
    return { ...full, deltas }
  }
  const manifest = {
    version,
    platforms: {
      'darwin-aarch64': platform('darwin-aarch64', 'macOS-arm64.app.tar.gz'),
      'windows-x86_64': platform('windows-x86_64', 'Windows-x64-compact-setup.exe'),
    },
  }
  writeFileSync(join(dir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n')
  return true
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { GITHUB_REF_NAME, VELL_UPDATER_PUBLIC_KEY } = process.env
  if (!signUpdates('release', GITHUB_REF_NAME, VELL_UPDATER_PUBLIC_KEY?.trim(), process.env))
    console.warn('::notice::No updater key configured. Publishing manual downloads only.')
}
