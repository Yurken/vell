import { invoke } from '@tauri-apps/api/core'
import { cacheEpoch, cachedVector, vectorId, storeVector } from './cache'
import { cosine } from './ranking'

const stored = 'vell-search-local'
export type Config = { model: string; port: string }
export const limit = 3000
export function getConfig(): Config {
  const defaults = { port: '11434', model: '' }
  try {
    const value = JSON.parse(localStorage.getItem(stored) ?? '{}')
    return typeof value.model === 'string' && typeof value.port === 'string' ? value : defaults
  } catch {
    return defaults
  }
}
export function saveConfig(cfg: Config) {
  try {
    localStorage.setItem(stored, JSON.stringify(cfg))
  } catch {
    /* Incognito storage may be unavailable. */
  }
}

export function vectorSettings(cfg: Config) {
  const port = Number(cfg.port)
  const model = cfg.model.trim()
  if (
    !/^\d{1,5}$/u.test(cfg.port) ||
    !Number.isInteger(port) ||
    port <= 0 ||
    port > 65535 ||
    !model ||
    model.length > 120 ||
    new TextEncoder().encode(model).length > 240 ||
    /\p{Cc}/u.test(model)
  )
    return
  return { port, model }
}

// Only the user-selected service can receive authorized text. Recheck the
// grant before and after each asynchronous step, including cache hits.
export async function vectorSearch(
  { port, model }: NonNullable<ReturnType<typeof vectorSettings>>,
  query: string,
  texts: string[],
  guard: () => void,
  eligible: (index: number) => boolean,
  progress?: (count: number, total: number, reused: number) => void,
) {
  const epoch = cacheEpoch()
  const check = () => {
    guard()
    if (epoch !== cacheEpoch()) throw Error('本机索引已清除。')
  }
  check()
  // Filter before embedding and retain the original coordinates for fusion
  // and read-back. A missing identifier needs no model call, even for the query.
  const indices = texts.flatMap((_, index) => (eligible(index) ? [index] : []))
  const scores: { index: number; score: number }[] = []
  if (!indices.length) return { scores, reused: 0 }
  const request = (input: string[]) => invoke<number[][]>('local_embeddings', { port, model, input })
  const [q] = await request([query])
  check()
  const needle = Float32Array.from(q)
  const scope = JSON.stringify([port, model, needle.length])
  let reused = 0
  for (let base = 0; base < indices.length; base += 16) {
    const rows = await Promise.all(
      indices.slice(base, base + 16).map(async (index) => {
        const text = texts[index]
        const key = await vectorId(scope, text)
        const cached = await cachedVector(key, needle.length)
        return { key, index, text, cached }
      }),
    )
    check()
    const missing = rows.filter((r) => !r.cached)
    reused += rows.length - missing.length
    const vectors = missing.length ? await request(missing.map((p) => p.text)) : []
    check()
    let next = 0
    await Promise.all(
      rows.map(async (row) => {
        const v = row.cached ?? Float32Array.from(vectors[next++])
        scores.push({ index: row.index, score: cosine(needle, v) })
        if (!row.cached) await storeVector(row.key, v, epoch)
      }),
    )
    check()
    progress?.(scores.length, indices.length, reused)
  }
  return { scores, reused }
}
