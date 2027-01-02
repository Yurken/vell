// Manual release builds use an installed signing identity on a trusted machine.
// The pull-request workflow never receives certificates or distribution keys.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export function signingPlan(platform, env) {
  if (platform === 'darwin') {
    const identity = env.APPLE_SIGNING_IDENTITY ?? ''
    if (!/^Developer ID Application: [^\r\n]+ \([A-Z0-9]{10}\)$/.test(identity))
      throw Error('Set APPLE_SIGNING_IDENTITY to a full Developer ID Application identity.')
    return { format: 'app', bundle: { macOS: { signingIdentity: identity } } }
  }
  if (platform !== 'win32') throw Error('Build on macOS or Windows.')
  const certificateThumbprint = env.VELL_WINDOWS_CERTIFICATE?.toUpperCase()
  if (!certificateThumbprint || !/^[A-F0-9]{40}$/.test(certificateThumbprint))
    throw Error('Set VELL_WINDOWS_CERTIFICATE to the installed signing certificate thumbprint.')
  const timestamp = URL.parse(env.VELL_TIMESTAMP_URL ?? '')
  if (
    !timestamp ||
    timestamp.protocol !== 'https:' ||
    timestamp.username ||
    timestamp.password ||
    timestamp.search ||
    timestamp.hash
  )
    throw Error('Set VELL_TIMESTAMP_URL to the HTTPS RFC 3161 timestamp service.')
  return {
    format: 'nsis',
    bundle: {
      windows: { certificateThumbprint, digestAlgorithm: 'sha256', timestampUrl: timestamp.href, tsp: true },
    },
  }
}

function verify(dir, plan) {
  if (plan.format === 'app') {
    const app = join(dir, 'macos', 'Vell.app')
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
    const result = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', app], { encoding: 'utf8' })
    if (
      result.status ||
      !result.stderr.split('\n').includes('Authority=' + plan.bundle.macOS.signingIdentity)
    )
      throw Error('The application did not match the requested Developer ID.')
    return app
  }
  const nsis = join(dir, 'nsis')
  const files = readdirSync(nsis).filter((file) => file.endsWith('-setup.exe'))
  if (files.length !== 1) throw Error('Expected one Windows installer.')
  const installer = join(nsis, files[0])
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:VELL_SIGNED_FILE; if($s.Status -ne 'Valid' -or $s.SignerCertificate.Thumbprint -ne $env:VELL_WINDOWS_CERTIFICATE -or !$s.TimeStamperCertificate){exit 1}",
    ],
    { env: { ...process.env, VELL_SIGNED_FILE: installer }, stdio: 'inherit' },
  )
  return installer
}

function build() {
  const plan = signingPlan(process.platform, process.env)
  const root = fileURLToPath(new URL('..', import.meta.url))
  const output = join(root, 'src-tauri', 'target', 'signed')
  mkdirSync(output, { recursive: true })
  const target = mkdtempSync(join(output, 'build-'))
  const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
  execFileSync(
    process.execPath,
    [
      cli,
      'build',
      '--ci',
      '--bundles',
      plan.format === 'app' ? 'app,dmg' : plan.format,
      '--config',
      JSON.stringify({ bundle: plan.bundle }),
      '--',
      '--locked',
    ],
    { cwd: root, stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target } },
  )
  const bundle = join(target, 'release', 'bundle')
  const artifact = verify(bundle, plan)
  console.log('Verified local signature on ' + artifact)
  if (plan.format === 'app') {
    const prefix = join(target, 'Vell')
    execFileSync('/bin/bash', [join(root, 'scripts/package-macos.sh'), bundle, prefix], {
      stdio: 'inherit',
    })
    console.log('Verified macOS installer at ' + prefix + '.dmg')
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) build()
