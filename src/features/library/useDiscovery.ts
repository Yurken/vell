import type { DiscoveryResume } from './discoveryResume'
import { useEffect, useRef, useState } from 'react'
import { isTauri, invoke } from '@tauri-apps/api/core'
import { parseBibliography, parseCrossref } from './bibliography'
import { readBibliographyFile } from './useBibliographyFile'
import type { Citation } from './types'
import type { LibraryProps } from './shared'
import { failedSearch, savedTerm, stashResults } from './savedSearches'

export async function queryCrossref(query: string) {
  if (!isTauri()) throw new Error('请在 Vell 桌面端检索 Crossref。')
  const json = await invoke<string>('search_papers', { query: query.trim() })
  return parseCrossref(json)
}

const message = (reason: unknown) =>
  reason instanceof SyntaxError
    ? '检索结果格式无效。'
    : reason instanceof Error
      ? reason.message
      : String(reason)

export function useDiscovery(
  { allowOnline, edit, project }: Pick<LibraryProps, 'allowOnline' | 'edit' | 'project'>,
  resume?: DiscoveryResume,
) {
  const [progress, setProgress] = useState('')
  const [pasted, setPasted] = useState('')
  const [previous, setPrevious] = useState<Set<string> | undefined>(resume?.previous)
  const [error, setError] = useState('')
  const [records, setRecords] = useState<Citation[] | undefined>(resume?.records)
  const [picked, setPicked] = useState<string[]>(resume?.picked ?? [])
  // Native calls cannot be interrupted. Invalidate their responses and stop
  // scheduling any remaining requests if the dialog closes or consent changes.
  const generation = useRef(0)
  useEffect(
    () => () => {
      generation.current++
      setProgress('')
    },
    [project.id, allowOnline],
  )
  function stop() {
    generation.current++
    setProgress('')
  }
  function reset() {
    stop()
    setPicked([])
    setPrevious(undefined)
    setError('')
    setRecords(undefined)
  }
  async function load(fn: () => Promise<Citation[]>, file = false) {
    if (progress) return
    reset()
    const run = generation.current
    setProgress('正在读取书目…')
    try {
      const rows = await fn()
      if (run === generation.current) {
        if (file) setPasted('')
        setRecords(rows)
      }
    } catch (reason) {
      if (run === generation.current) setError(message(reason))
    } finally {
      if (run === generation.current) setProgress('')
    }
  }
  function readFile(file: File) {
    return load(() => readBibliographyFile(file), true)
  }
  async function search(input: string | string[]) {
    if (progress || !allowOnline) return
    const batch = Array.isArray(input)
    const terms = batch
      ? [...new Set(input.map((q) => savedTerm(project, q)?.query).filter((q): q is string => !!q))]
      : [input.trim()]
    if (!terms.length || terms.some((q) => !q.trim() || q.length > 500)) return
    // A retry of the same query keeps the last successful results and
    // selections until a replacement arrives. Editing the query still resets.
    stop()
    setError('')
    setPrevious(undefined)
    const run = generation.current
    let failures = 0
    for (const [index, query] of terms.entries()) {
      if (run !== generation.current) return
      setProgress('正在检索 Crossref' + (batch ? ' · ' + (index + 1) + ' / ' + terms.length : '') + '…')
      const saved = savedTerm(project, query)
      try {
        const rows = await queryCrossref(query)
        if (run !== generation.current) return
        if (saved) {
          let prior: Set<string> | undefined
          edit((p) => {
            prior = stashResults(p, query, rows)
            if (!batch) p.activeSearch = saved.query
          })
          if (!batch && saved.checked !== undefined) setPrevious(prior)
        } else {
          setPicked([])
          setRecords(rows)
        }
      } catch (reason) {
        if (run !== generation.current) return
        if (saved) edit((p) => failedSearch(p, query))
        failures++
        setError(batch ? failures + ' 个主题检索失败 · ' + message(reason) : message(reason))
      }
    }
    if (run === generation.current) setProgress('')
  }
  return {
    pasted,
    setPasted,
    progress,
    error,
    records,
    picked,
    setPicked,
    previous,
    readFile,
    search,
    reset,
    stop,
    parse: (text: string) => load(async () => parseBibliography(text)),
  }
}
