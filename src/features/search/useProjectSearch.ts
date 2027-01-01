import { useEffect, useMemo, useState, useRef } from 'react'
import type { Project } from '../../shared/model'
import { matchingActions, unavailable, withTools } from '../tools/catalog'
import { find, type Hit } from '../workspace/shared'
import { useFullText } from './useFullText'
import { usePageMatches } from './usePageMatches'
import { localTexPassages, vectorCorpus, within, type Scope, type Passage } from './corpus'
import { findAnnotations } from './annotationSearch'
import { literalPassages } from './transfer'
import { limit, localResults, useHybrid } from './useHybrid'
import { searchRoute, searchText } from './autoSearch'
import { containsIdentifier, identifyPage } from './identifiers'
import { describeOverlap } from './overlap'
import { measurementQuery } from './measurements'
import { texResultLine } from './texSearch'
import { forgetSearch, resultKey, resumeSearch, saveSearch, type Result } from './continuation'
import { splitTargets } from './split'
import { useSearchCursor } from './useSearchCursor'

export const quickDestination = (hit: Hit) =>
  hit.category === '前往' && ['papers', 'notes', 'write'].includes(hit.tab)

const preference = 'vell-smart-search'
function smartDefault() {
  try {
    return localStorage.getItem(preference) === '1'
  } catch {
    return false
  }
}

export function useProjectSearch(p: Project, initial?: string, blocked = false) {
  const [saved] = useState(() => {
    const last = resumeSearch(p)
    if (!last || initial === undefined || initial === last.q) return last
    return {
      ...last,
      q: initial,
      ranked: undefined,
      literalOnly: false,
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
  const [smart, setSmart] = useState(() => saved?.smart ?? smartDefault())
  const [literalOnly, setLiteralOnly] = useState(saved?.literalOnly ?? false)
  const [composing, setComposing] = useState(false)
  const [settled, settle] = useState(false)
  const [expanded, setExpanded] = useState(saved?.expanded?.id)
  const [splitIndex, choose] = useState(saved?.splitIndex ?? 0)
  function expand(id?: string) {
    setExpanded(id)
    choose(0)
  }
  const [picked, select] = useState<Passage[]>(saved?.picked ?? [])
  const [clear, confirmClear] = useState(false)
  const request = useHybrid(saved?.ranked)
  const allowPdf = !!p.papers.length && (scope === 'all' || scope === 'papers')
  const active = allowPdf && include
  const scan = useFullText(p, active, selected, saved?.paused)
  const only = active ? selected : ''
  const automatic = smart && !advanced
  const query = automatic ? searchText(q) : q
  const route = automatic && !literalOnly ? searchRoute(q) : 'exact'
  const hits = useMemo(
    () => (only || request.items ? [] : find(p, query).filter((hit) => within(hit, scope))),
    [only, request.items, p, query, scope],
  )
  // Navigation and built-in skills must remain immediate, including names with spaces.
  const shortcut =
    route !== 'exact' &&
    !only &&
    (hits.some((hit) => hit.category === '前往') || (scope === 'all' && !!matchingActions(query).length))
  const order = route !== 'exact' && !shortcut
  const waiting = order && !settled && !request.items && !request.pending && !request.message
  useEffect(() => {
    if (!waiting || composing || scan.running) return
    const timer = setTimeout(() => settle(true), 350)
    return () => clearTimeout(timer)
  }, [waiting, composing, scan.running, q, scope, only, active])
  const rankLocally = order && settled && !scan.running
  const suggestHybrid = order && route === 'hybrid' && request.available && !waiting && !scan.running
  const build = advanced || rankLocally || suggestHybrid
  const corpus = useMemo(
    () => (build ? vectorCorpus(p, scope, active ? scan.papers : [], only) : []),
    [build, p, scope, active, scan.papers, only],
  )
  // LaTeX source files have local navigation anchors. Keep them out of the
  // embedding request, including when the advanced panel is open.
  const keywords = useMemo(
    () => ((advanced || rankLocally) && !only ? corpus.concat(localTexPassages(p, scope)) : corpus),
    [advanced, rankLocally, only, corpus, p, scope],
  )
  const local = useMemo(
    () => (rankLocally ? localResults(query, keywords) : undefined),
    [rankLocally, query, keywords],
  )
  const hybrid = {
    ...request,
    items: request.items ?? local?.items,
    message: request.message || local?.message || '',
  }
  const quickHybrid = suggestHybrid && !!corpus.length && corpus.length <= limit
  const pages = usePageMatches(scan.papers, active && !waiting && !hybrid.items ? query : '')
  const literal = useMemo(() => {
    if (hybrid.items || waiting) return []
    if (only) {
      const paper = p.papers.find((f) => f.id === only)
      return paper && query.trim() ? literalPassages(p, findAnnotations(paper, query), query) : []
    }
    if (!query.trim() && scope === 'all') {
      const quick = hits.filter(quickDestination)
      return literalPassages(p, [...quick, ...hits.filter((hit) => !quick.includes(hit))], query)
    }
    return literalPassages(p, hits, query)
  }, [only, hybrid.items, waiting, hits, p, query, scope])
  const ranked = useMemo(
    () =>
      hybrid.items &&
      identifyPage(
        query,
        hybrid.items.map((item) => ({
          item,
          hit: texResultLine(item.hit, query),
          match: item.match,
          snippet: item.material.text,
          identifierTitle: item.identifierTitle ?? item.searchTitle,
          ...describeOverlap(query, item.material.text, item.searchTitle),
        })),
      ),
    [query, hybrid.items],
  )
  const matches: Result[] = ranked?.items ?? [
    ...literal,
    ...(active && !waiting ? pages.items.map((item) => ({ hit: item.hit, item })) : []),
  ]
  const result = scope === 'all' && !only && !advanced && !ranked ? withTools(matches, query) : matches
  const pending = waiting || hybrid.pending || (active && (scan.running || pages.running))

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
    settle(false)
    cursor.resetCursor()
    expand(undefined)
    setLost(0)
    hybrid.reset()
    confirmClear(false)
  }
  function updateQuery(value: string) {
    reset()
    setLiteralOnly(false)
    setQ(value)
  }
  function toggleSmart() {
    const enabled = !automatic
    reset()
    setLiteralOnly(false)
    configure(false)
    setSmart(enabled)
    try {
      localStorage.setItem(preference, enabled ? '1' : '0')
    } catch {
      // A restricted browser may keep the preference only for this dialog.
    }
    input.current?.focus()
  }
  function startOver() {
    forgetSearch(p.id)
    updateQuery('')
    setScope('all')
    setSelected('')
    setInclude(false)
    configure(false)
    select([])
    scan.resume()
    input.current?.focus()
  }
  const numeric = !!measurementQuery(query)
  const identifier = containsIdentifier(query)
  const offerRanking =
    !advanced &&
    !pending &&
    !!query.trim() &&
    (!!ranked || !result.length || numeric || identifier || literalOnly || !!hybrid.message)
  function toggleRanking() {
    if (!offerRanking) return
    reset()
    setLiteralOnly(!!ranked)
    if (!ranked) {
      const local = vectorCorpus(p, scope, active ? scan.papers : [], only)
      void hybrid.search(query, only ? local : local.concat(localTexPassages(p, scope)), false)
    }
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
      smart,
      literalOnly,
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
  const ready = q.trim() && !hybrid.pending && !(active && scan.running)
  function toggle(item: Passage) {
    select((current) =>
      current.some((x) => x.id === item.id) ? current.filter((x) => x.id !== item.id) : [...current, item],
    )
  }

  return {
    q,
    updateQuery,
    setComposing,
    automatic,
    toggleSmart,
    quickHybrid,
    query,
    identifier,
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
    keywords,
    result,
    unmatchedIdentifiers: ranked?.unmatchedIdentifiers,
    numeric,
    offerRanking,
    toggleRanking,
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
