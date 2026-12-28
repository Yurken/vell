import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// DSH resolves its version relative to import.meta.url. The packaged sidecar
// ships as one file, so bind that lookup to the pinned source version at build time.
const dshVersion = {
  name: 'dsh-version',
  setup(build) {
    const attribution = resolve('vendor/dsh/packages/llm/llm/src/attribution.ts')
    build.onLoad({ filter: /[\\/]attribution\.ts$/ }, async ({ path }) => {
      if (path !== attribution) return
      const source = await readFile(path, 'utf8')
      const { version } = JSON.parse(await readFile('vendor/dsh/origin.json', 'utf8'))
      const lookup = "createRequire(import.meta.url)('../package.json')"
      if (!source.includes(lookup) || typeof version !== 'string' || !version) {
        throw new Error('Check the DSH attribution lookup and pinned version')
      }
      return { loader: 'ts', contents: source.replace(lookup, () => JSON.stringify({ version })) }
    })
  },
}

const notices = await Promise.all([
  'vendor/dsh/LICENSE',
  'vendor/dsh/vendor/cordis/LICENSE',
  'vendor/dsh/vendor/cosmokit/LICENSE',
  'vendor/dsh/vendor/schemastery/LICENSE',
  'node_modules/zod/LICENSE'
].map(async file => file + '\n' + await readFile(file, 'utf8')))

// No launcher, plugin discovery, disk sessions, network service or user-level DSH install.
const result = await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/vell.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22.19',
  tsconfig: 'tsconfig.json',
  plugins: [dshVersion],
  metafile: true,
  banner: { js: '/*!\n' + notices.join('\n') + '\n*/' },
})
for (const output of Object.values(result.metafile.outputs)) {
  if (output.imports.some(item => !item.path.startsWith('node:'))) {
    throw new Error('Unexpected external runtime dependency')
  }
}
if (!Object.keys(result.metafile.inputs).includes('vendor/dsh/packages/core/agent-loop/src/agent.ts')) {
  throw new Error('Missing DSH AgentLoop')
}
