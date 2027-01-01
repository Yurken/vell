import { useEffect, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { clearIndex } from './cache'
import { combine, lexical, type Ranked } from './ranking'
import { type Config, getConfig, limit, saveConfig, vectorSearch, vectorSettings } from './vectorSearch'
import { keywordLimit, type Passage } from './corpus'
import { measurementQuery } from './measurements'

export { limit }

const closed = {
  message: '',
  progress: 0,
  total: 0,
  reused: 0,
  pending: false,
  items: undefined as Ranked[] | undefined,
}

function corpusNotice(size: number) {
  if (!size) return '当前范围没有可排序的资料。'
  if (size > keywordLimit) return '待排序的段落超过 2 万，请缩小范围。'
  return ''
}

// Automatic ordering is strictly local. No settings, cache or model calls.
export function localResults(query: string, corpus: Passage[]) {
  const message = corpusNotice(corpus.length)
  if (message) return { items: undefined, message }
  return { items: combine(corpus, lexical(query, corpus), []), message }
}

export function useHybrid(previous?: Ranked[]) {
  const [cfg, change] = useState(getConfig)
  const [state, set] = useState(() =>
    previous ? { ...closed, items: previous, message: '已恢复上次排序' } : closed,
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
  const settings = vectorSettings(cfg)
  const valid = !!settings
  async function search(query: string, corpus: Passage[], semantic: boolean) {
    if (!query.trim() || state.pending || (semantic && (!valid || corpus.length > limit))) return
    const message = corpusNotice(corpus.length)
    if (message) {
      set({ ...closed, message })
      return
    }
    const seq = ++session.current
    const active = () => session.current === seq
    const ranking = lexical(query, corpus)
    const fallback = combine(corpus, ranking, [])
    if (!semantic) {
      set({ ...closed, items: fallback })
      return
    }
    if (!isTauri() || !settings) {
      set({ ...closed, items: fallback, message: '浏览器仅显示关键词结果。请在桌面版连接本机向量服务。' })
      return
    }
    saveConfig(cfg)
    set({ ...closed, pending: true })
    try {
      const { scores, reused } = await vectorSearch(
        settings,
        query,
        corpus.map((p) => p.material.text),
        () => {
          if (!active()) throw Error('检索已停止。')
        },
        ranking.eligible,
        (progress, total, reused) => set((s) => ({ ...s, progress, total, reused })),
      )
      if (active()) {
        set({
          ...closed,
          items: combine(corpus, ranking, scores),
          progress: scores.length,
          total: scores.length,
          reused,
          message: scores.length || fallback.length ? '' : measurementQuery(query)
            ? '未找到完整数值，未调用向量模型。'
            : '未找到匹配的编号，未调用向量模型。',
        })
      }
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
    available: valid && isTauri(),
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
