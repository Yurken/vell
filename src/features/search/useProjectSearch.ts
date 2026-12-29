import { useEffect, useMemo, useState, useRef } from 'react'
import type { Project } from '../../shared/model'
import { unavailable, withTools } from '../tools/catalog'
import { find, type Hit } from '../workspace/shared'
import { useFullText } from './useFullText'
import { usePageMatches } from './usePageMatches'
import { vectorCorpus, within, type Scope, type Passage } from './corpus'
import { findAnnotations } from './annotationSearch'
import { literalPassages } from './transfer'
import { useHybrid } from './useHybrid'
import { forgetSearch, resultKey, resumeSearch, saveSearch, type Result } from './continuation'
import { splitTargets } from './split'
import { useSearchCursor } from './useSearchCursor'

export const quickDestination = (hit: Hit) =>
  hit.category === '前往' && ['papers', 'notes', 'write'].includes(hit.tab)

export function useProjectSearch(p: Project, initial?: string, blocked = false) {
  const [saved] = useState(() => {
    const last = resumeSearch(p)
    if (!last || initial === undefined || initial === last.q) return last
    return {
      ...last,
      q: initial,
      ranked: undefined,
      expanded: undefined,
      current: undefined,
      staleCurrent: false,
      top: 0,
    }
  })
  const [q, setQ] = useState(initial ?? saved?.q ?? '')
  const [scope, setScope] = useState<Scope>(saved?.scope ?? 'all')
  const [include, setInclude] = useState(saved?.include ?? false)
  const [selected, setSelected] = useState(saved?.selected ?? '')
  const [advanced, configure] = useState(saved?.advanced ?? false)
  const [expanded, setExpanded] = useState(saved?.expanded?.id)
  const [splitIndex, choose] = useState(saved?.splitIndex ?? 0)
  function expand(id?: string) {
    setExpanded(id)
    choose(0)
  }
  const [picked, select] = useState<Passage[]>(saved?.picked ?? [])
  const [clear, confirmClear] = useState(false)
  const hybrid = useHybrid(saved?.ranked)
  const allowPdf = !!p.papers.length && (scope === 'all' || scope === 'papers')
  const active = allowPdf && include
  const scan = useFullText(p, active, selected, saved?.paused)
  const pages = usePageMatches(scan.papers, active ? q : '')
  const only = active ? selected : ''
  const corpus = useMemo(
    () => (advanced ? vectorCorpus(p, scope, active ? scan.papers : [], only) : []),
    [advanced, p, scope, active, scan.papers, only],
  )
  const literal = useMemo(() => {
    if (hybrid.items) return []
    if (only) {
      const paper = p.papers.find((f) => f.id === only)
      return paper && q.trim() ? literalPassages(p, findAnnotations(paper, q), q) : []
    }
    const hits = find(p, q).filter((hit) => within(hit, scope))
    if (!q.trim() && scope === 'all') {
      const quick = hits.filter(quickDestination)
      return literalPassages(p, [...quick, ...hits.filter((hit) => !quick.includes(hit))], q)
    }
    return literalPassages(p, hits, q)
  }, [only, hybrid.items, p, q, scope])
  const matches: Result[] = hybrid.items
    ? hybrid.items.map((item) => ({ item, hit: item.hit, match: item.match }))
    : [...literal, ...(active ? pages.items.map((item) => ({ hit: item.hit, item })) : [])]
  const result = scope === 'all' && !only && !advanced ? withTools(matches, q) : matches
  const pending = hybrid.pending || (active && (scan.running || pages.running))

  const choices = useMemo(() => splitTargets(p), [p])
  const input = useRef<HTMLInputElement>(null)
  const cursor = useSearchCursor(
    result,
    saved,
    resultKey,
    (row) => !!row.hit.tool && unavailable(row.hit.tool, blocked),
    pending,
  )
  const [lost, setLost] = useState(saved?.lost ?? 0)
  useEffect(() => {
    if (saved?.q) input.current?.select()
  }, [saved])
  function reset() {
    cursor.resetCursor()
    expand(undefined)
    setLost(0)
    hybrid.reset()
    confirmClear(false)
  }
  function startOver() {
    forgetSearch(p.id)
    reset()
    setQ('')
    setScope('all')
    setSelected('')
    setInclude(false)
    configure(false)
    select([])
    scan.resume()
    input.current?.focus()
  }
  const dirty = !!(q || scope !== 'all' || include || advanced || picked.length || selected || lost)
  function save(row?: Result) {
    const focus = row ?? result[cursor.activeIndex]
    saveSearch(p.id, {
      q,
      scope,
      include,
      advanced,
      selected,
      paused: scan.stopped,
      top: cursor.list.current?.scrollTop ?? 0,
      current: row ? resultKey(row) : cursor.current,
      staleCurrent: !row && cursor.staleCurrent,
      visited: focus
        ? focus.item
        : cursor.current && cursor.current === saved?.current
          ? saved.visited
          : undefined,
      splitIndex,
      expanded: expanded ? result.find((r) => r.item?.id === expanded)?.item : undefined,
      ranked: hybrid.items,
      picked,
    })
  }
  const ready =
    q.trim() && corpus.length > 0 && corpus.length <= 20000 && !hybrid.pending && !(active && scan.running)
  function toggle(item: Passage) {
    select((current) =>
      current.some((x) => x.id === item.id) ? current.filter((x) => x.id !== item.id) : [...current, item],
    )
  }

  return {
    q,
    setQ,
    scope,
    setScope,
    include,
    setInclude,
    selected,
    setSelected,
    advanced,
    configure,
    expanded,
    splitIndex,
    choose,
    expand,
    picked,
    select,
    clear,
    confirmClear,
    hybrid,
    allowPdf,
    active,
    scan,
    pages,
    corpus,
    result,
    pending,
    ready,
    toggle,
    reset,
    startOver,
    save,
    ...cursor,
    lost,
    dirty,
    input,
    choices,
  }
}
