import { useEffect, useRef, useState } from 'react'
import { isTauri, invoke } from '@tauri-apps/api/core'
import { cacheEpoch, clearIndex, cachedVector, vectorId, storeVector } from './cache'
import { combine, cosine, lexical, type Ranked } from './ranking'
import type { Passage } from './corpus'

const stored = 'vell-search-local'
type Config = { model: string; port: string }
export const limit = 3000
function getConfig(): Config {
  const defaults = { port: '11434', model: '' }
  try {
    const value = JSON.parse(localStorage.getItem(stored) ?? '{}')
    return typeof value.model === 'string' && typeof value.port === 'string' ? value : defaults
  } catch {
    return defaults
  }
}
function saveConfig(cfg: Config) {
  try {
    localStorage.setItem(stored, JSON.stringify(cfg))
  } catch {
    /* Incognito storage may be unavailable. */
  }
}

const closed = {
  message: '',
  progress: 0,
  reused: 0,
  pending: false,
  items: undefined as Ranked[] | undefined,
}
export function useHybrid(previous?: Ranked[]) {
  const [cfg, change] = useState(getConfig)
  const [state, set] = useState(() =>
    previous?.length ? { ...closed, items: previous, message: '已恢复上次排序' } : closed,
  )
  const session = useRef(0)
  useEffect(
    () => () => {
      session.current++
    },
    [],
  )
  function reset() {
    session.current++
    set(closed)
  }
  function stop() {
    session.current++
    set((s) => ({ ...s, pending: false, message: '检索已停止，已完成的索引可复用。' }))
  }
  async function clear() {
    const seq = ++session.current
    set({ ...closed, pending: true })
    try {
      await clearIndex()
      if (seq === session.current) set({ ...closed, message: '本机全文与向量索引已清除。' })
    } catch {
      if (seq === session.current) set({ ...closed, message: '索引正在使用，请稍后重试。' })
    }
  }
  const port = Number(cfg.port)
  const model = cfg.model.trim()
  const valid = Number.isInteger(port) && port > 0 && port <= 65535 && model.length > 0 && model.length <= 120
  async function search(query: string, corpus: Passage[], semantic: boolean) {
    if (!query.trim() || !corpus.length || state.pending || (semantic && (!valid || corpus.length > limit)))
      return
    const seq = ++session.current
    const active = () => session.current === seq
    const epoch = cacheEpoch()
    const words = lexical(query, corpus)
    const fallback = combine(corpus, words, [])
    if (!semantic) {
      set({ ...closed, items: fallback })
      return
    }
    if (!isTauri()) {
      set({ ...closed, items: fallback, message: '浏览器仅显示关键词结果。请在桌面版连接本机向量服务。' })
      return
    }
    saveConfig(cfg)
    set({ ...closed, pending: true })
    try {
      const request = (input: string[]) => invoke<number[][]>('local_embeddings', { port, model, input })
      const [q] = await request([query])
      if (!active()) return
      const needle = Float32Array.from(q)
      const scope = JSON.stringify([port, model, needle.length])
      const scores: { index: number; score: number }[] = []
      let reused = 0
      for (let base = 0; base < corpus.length; base += 16) {
        const rows = await Promise.all(
          corpus.slice(base, base + 16).map(async (p, i) => {
            const key = await vectorId(scope, p.material.text)
            const cached = await cachedVector(key, needle.length)
            return { key, index: base + i, text: p.material.text, cached }
          }),
        )
        if (!active()) return
        const missing = rows.filter((r) => !r.cached)
        reused += rows.length - missing.length
        const vectors = missing.length ? await request(missing.map((p) => p.text)) : []
        if (!active()) return
        let next = 0
        await Promise.all(
          rows.map(async (row) => {
            const v = row.cached ?? Float32Array.from(vectors[next++])
            scores.push({ index: row.index, score: cosine(needle, v) })
            if (!row.cached) await storeVector(row.key, v, epoch)
          }),
        )
        if (!active()) return
        set((s) => ({ ...s, progress: scores.length, reused }))
      }
      if (active()) set({ ...closed, items: combine(corpus, words, scores), progress: scores.length, reused })
    } catch (e) {
      if (active())
        set({
          ...closed,
          items: fallback,
          message: (typeof e === 'string' ? e : '向量服务不可用。') + ' 已保留关键词结果。',
        })
    }
  }
  return {
    ...state,
    cfg,
    valid,
    change: (c: Config) => {
      reset()
      change(c)
    },
    search,
    stop,
    clear,
    reset,
  }
}
