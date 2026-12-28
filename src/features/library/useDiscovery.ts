import { useEffect, useRef, useState } from 'react'
import { isTauri, invoke } from '@tauri-apps/api/core'
import { parseBibliography, parseCrossref } from './bibliography'
import type { Citation } from './types'
import type { LibraryProps } from './shared'
import { recordResults, savedTerm } from './savedSearches'

export async function queryCrossref(query: string) {
  if (!isTauri()) throw new Error('请在 Vell 桌面端检索 Crossref。')
  const json = await invoke<string>('search_papers', { query: query.trim() })
  return parseCrossref(json)
}

export function useDiscovery({
  allowOnline,
  edit,
  project,
}: Pick<LibraryProps, 'allowOnline' | 'edit' | 'project'>) {
  const [loading, setLoading] = useState(false)
  const [previous, setPrevious] = useState<Set<string>>()
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const [error, setError] = useState('')
  const [records, setRecords] = useState<Citation[]>()
  const reset = () => {
    setPrevious(undefined)
    setError('')
    setRecords(undefined)
  }
  async function load(fn: () => Promise<Citation[]>) {
    if (loading) return
    reset()
    setLoading(true)
    try {
      setRecords(await fn())
    } catch (reason) {
      setError(
        reason instanceof SyntaxError
          ? '检索结果格式无效。'
          : reason instanceof Error
            ? reason.message
            : String(reason),
      )
    } finally {
      setLoading(false)
    }
  }
  function readFile(file: File) {
    return load(async () => {
      if (file.size > 8 * 1024 * 1024) throw new Error('单次最多导入 8 MiB 书目。')
      const text = await file.text()
      if (text.includes('\ufffd')) throw new Error('书目包含无法识别的字符，请另存为 UTF-8。')
      return parseBibliography(text)
    })
  }
  function search(query: string) {
    if (!allowOnline || !query.trim()) return
    const term = savedTerm(project, query)
    return load(async () => {
      const rows = await queryCrossref(query)
      if (term && active.current) {
        if (term.checked !== undefined) setPrevious(new Set(term.seen))
        edit((p) => {
          const saved = savedTerm(p, query)
          if (saved) recordResults(saved, rows)
        })
      }
      return rows
    })
  }
  return {
    loading,
    error,
    records,
    previous,
    readFile,
    search,
    reset,
    parse: (text: string) => load(async () => parseBibliography(text)),
  }
}
