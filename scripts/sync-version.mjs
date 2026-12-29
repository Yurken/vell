import { readFile, writeFile } from 'node:fs/promises'

const mode = process.argv[2]
if (process.argv.length !== 3 || !['--check', '--write'].includes(mode)) {
  throw Error('Usage: node scripts/sync-version.mjs --check | --write')
}
const source = new URL('../package.json', import.meta.url)
const { version, name } = JSON.parse(await readFile(source, 'utf8'))
if (
  name !== 'vell' ||
  typeof version !== 'string' ||
  !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version)
) {
  throw Error('Expected a numeric Vell release version in package.json')
}

// Only change the release field. Keep comments, line endings and all dependency versions.
const formats = [
  ['Cargo.toml', /^(\[package\]\r?\nname = "vell"\r?\nversion = )"[^"]+"/gm],
  ['Cargo.lock', /^(\[\[package\]\]\r?\nname = "vell"\r?\nversion = )"[^"]+"/gm],
  ['tauri.conf.json', /^( {2}"version":[ \t]*)"[^"]+"/gm],
]
const changes = []
for (const [file, pattern] of formats) {
  const path = new URL('../src-tauri/' + file, import.meta.url)
  const current = await readFile(path, 'utf8')
  if (current.match(pattern)?.length !== 1) throw Error('Missing or ambiguous Vell version in ' + file)
  const updated = current.replace(pattern, (_, prefix) => prefix + JSON.stringify(version))
  if (file.endsWith('.json') && JSON.parse(updated).version !== version) throw Error('Invalid Tauri version')
  if (updated !== current) changes.push({ file, path, updated })
}
if (mode === '--check' && changes.length) {
  throw Error('Run pnpm version:sync to set ' + changes.map((c) => c.file).join(', ') + ' to ' + version)
}
for (const { path, updated } of changes) await writeFile(path, updated)
console.log('Vell ' + version + ' · ' + (changes.length ? 'versions synchronized' : 'versions match'))
