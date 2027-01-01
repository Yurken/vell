import { isTauri } from '@tauri-apps/api/core'
import type { Project } from '../../shared/model'
import type { Ask } from '../actions/approval'
import { cacheEpoch } from './cache'
import { keywordLimit } from './corpus'
import { measurementQuery } from './measurements'
import { contentBoundary } from './sections'
import { excerpts, type Match, type SearchRecord } from './keywordSearch'
import { fuse, lexical, type Ranked } from './ranking'
import { getConfig, limit, vectorSearch, vectorSettings } from './vectorSearch'

export type HybridAccess = {
  origin: 'Vell 助手' | '外部 MCP 客户端'
  project: Project
  signal: AbortSignal
  ask: Ask
  guard: () => void
  scope?: string
}
type Result<T> =
  | { status: 'cancelled' }
  | { status: 'unavailable'; message: string }
  | {
      status: 'completed' | 'fallback'
      mode: 'hybrid' | 'keywords'
      candidateOnly: true
      message: string
      matches: (Match<T> & { match: Ranked['match']; similarity?: number })[]
    }

type HybridRow<T> = SearchRecord<T> & {
  keywordOnly?: boolean
  locate?: (offset: number, snippet: string) => { offset: number; snippet: string } | undefined
}

// Search tools can select a query but never the model, port or input documents.
export async function hybridSearch<T>(
  query: string,
  records: Iterable<HybridRow<T>>,
  access: HybridAccess,
): Promise<Result<T>> {
  const { project, origin, ask, signal } = access
  if (!query.trim() || query.length > 256) throw Error('混合检索需要 1 到 256 个字符。')
  const settings = vectorSettings(getConfig())
  if (!settings || !isTauri())
    return {
      status: 'unavailable',
      message: '尚未配置本机向量模型。可用 mode=keywords，或在桌面端项目搜索中设置并运行混合检索。',
    }
  const epoch = cacheEpoch()
  function guard() {
    signal.throwIfAborted()
    access.guard()
    const current = vectorSettings(getConfig())
    if (current?.port !== settings?.port || current?.model !== settings?.model || epoch !== cacheEpoch())
      throw Error('本机检索设置或索引已变化，请重新检索。')
  }
  guard()
  const passages = []
  let localCount = 0
  for (const { record, text, title, identifierTitle, locate, keywordOnly } of records) {
    const trimmed = title.trim()
    const heading = trimmed.slice(0, contentBoundary(trimmed, 0, 120)).replace(/[\uD800-\uDBFF]$/u, '')
    let first = true
    for (const { offset, snippet } of excerpts(text)) {
      const searchTitle = first ? heading : ''
      first = false
      if (!searchTitle && !snippet.trim()) continue
      if (keywordOnly) localCount++
      passages.push({
        record,
        keywordOnly,
        locate,
        offset,
        searchTitle,
        identifierTitle: identifierTitle ?? heading,
        material: { text: snippet },
      })
      if (passages.length > keywordLimit)
        return { status: 'unavailable', message: '待排序的段落超过 2 万，请缩小范围或使用 mode=keywords。' }
      if (passages.length - localCount > limit)
        return {
          status: 'unavailable',
          message: '向量检索最多处理 ' + limit + ' 段资料。请缩小范围或使用 mode=keywords。',
        }
    }
  }
  if (!passages.length)
    return {
      status: 'completed',
      mode: 'hybrid',
      candidateOnly: true,
      message: '所选范围内没有可检索的资料。',
      matches: [],
    }
  const approved = await ask(
    {
      projectId: project.id,
      project: project.name,
      origin,
      title: '本机混合检索',
      description:
        '本机向量服务将处理问题和未缓存的资料片段。Vell 会在本机缓存资料向量，并把候选片段返回给' +
        (origin === 'Vell 助手' ? '当前助手模型' : '请求检索的 MCP 客户端') +
        '。' +
        (localCount ? '其中 ' + localCount + ' 段 LaTeX 附属文件、导言和文末源码仅参与关键词排序。' : ''),
      fields: [
        ['检索内容', query],
        ['范围', (access.scope ?? '当前项目') + ' · ' + passages.length + ' 段'],
        ['本机服务', '127.0.0.1:' + settings.port],
        ['向量模型', settings.model],
      ],
      button: '允许本次检索',
    },
    signal,
  )
  if (approved !== true) return { status: 'cancelled' }
  guard()
  const ranking = lexical(query, passages)
  // Keep fusion indices stable without passing local-only text to the
  // embedding or cache layer, including multi-chunk files.
  const inputs = passages.map((p) => p.keywordOnly ? '' : [p.searchTitle, p.material.text].filter(Boolean).join('\n'))
  let semantic: { index: number; score: number }[] = []
  let fallback = false
  try {
    const response = await vectorSearch(
      settings,
      query,
      inputs,
      guard,
      (index) => !!inputs[index] && ranking.eligible(index),
    )
    semantic = response.scores
  } catch {
    guard()
    fallback = true
  }
  guard()
  const similarities = new Map(semantic.map(({ index, score }) => [index, Number(score.toFixed(3))]))
  const seen = new Set<T>()
  const matches = []
  const headings = []
  for (const { index, match } of fuse(ranking, semantic, passages)) {
    const { record, offset: start, locate, material, identifierTitle } = passages[index]
    if (seen.has(record)) continue
    const span = locate ? locate(start, material.text) : { offset: start, snippet: material.text }
    if (!span) continue
    const hit = { record, ...span, identifierTitle, match, similarity: similarities.get(index) }
    // An empty, semantically similar document heading must not consume the
    // only result slot for a record whose actual body is also a candidate.
    if (!span.snippet.trim() && match === '语义') headings.push(hit)
    else {
      seen.add(record)
      matches.push(hit)
    }
  }
  for (const hit of headings) {
    if (seen.has(hit.record)) continue
    seen.add(hit.record)
    matches.push(hit)
  }
  return fallback || !semantic.length
    ? {
        status: 'fallback',
        mode: 'keywords',
        candidateOnly: true,
        message: fallback
          ? '向量服务不可用，仅返回关键词候选。'
          : ranking.words.some((index) => !inputs[index] && ranking.eligible(index))
            ? '仅本地 LaTeX 源码符合检索条件，已按关键词排序，未调用向量模型。'
            : measurementQuery(query)
              ? '未找到完整数值，未调用向量模型。'
              : '未找到匹配的编号，未调用向量模型。其他关键词命中不能证明编号相同。',
        matches,
      }
    : {
        status: 'completed',
        mode: 'hybrid',
        candidateOnly: true,
        message: '候选可能与问题无关。similarity 是向量余弦相似度，请回查原文后再判断是否有依据。',
        matches,
      }
}
