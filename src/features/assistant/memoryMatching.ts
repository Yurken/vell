import type { AssistantMemory } from '../../shared/model'
import { identifiers, matchingIdentifiers, normalizeIdentifiers } from '../search/identifiers'
import { conflictsWithOrigins, type OriginProject } from './memoryOrigin'
import { triggerMatcher } from './memoryTriggers'

const common = new Set(
  '这个 那个 以及 可以 给我 我们 我的 需要 一个 如何 什么 帮我 请问 关于 进行 相关 记住 使用 项目 希望 用的 中的 the for and you with this that are please from'.split(
    ' ',
  ),
)

const pair = /^\p{Script=Han}{2}$/u

function terms(text: string) {
  const normalized = normalizeIdentifiers(text)
  const words = new Set<string>()
  for (const [word] of normalized.matchAll(/\p{Script=Han}+|[\p{Script=Latin}\p{N}]+/gu)) {
    if (/^\p{Script=Han}/u.test(word)) {
      const chars = Array.from(word)
      for (let i = 1; i < chars.length; i++) words.add(chars[i - 1] + chars[i])
    } else if (word.length > 1 && !/^\d+$/.test(word)) words.add(word)
  }
  for (const word of words) if (common.has(word)) words.delete(word)
  return { text, normalized, words, ids: identifiers(normalized) }
}

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })

// Keep the complete query word(s) behind each pair. In 训练|集训营 the
// pair 练集 only counts if 训练集训营 is present, unlike 训练|集.
// Segment the question once, never each saved memory on every keystroke.
function queryPhrases(text: string) {
  const phrases = new Map<string, Set<string>>()
  function add(term: string, phrase: string) {
    const options = phrases.get(term) ?? new Set<string>()
    options.add(phrase)
    phrases.set(term, options)
  }
  let previous = ''
  let lastChar = ''
  for (const { segment } of segmenter.segment(text)) {
    // A boundary across the particle 的 adds no second topic. Preserve
    // terms such as 目的 where it is part of the word itself.
    if (segment === '的' || !/^\p{Script=Han}+$/u.test(segment)) {
      previous = ''
      continue
    }
    const chars = Array.from(segment)
    if (previous) add(lastChar + chars[0], previous + segment)
    for (let i = 1; i < chars.length; i++) add(chars[i - 1] + chars[i], segment)
    previous = segment
    lastChar = chars[chars.length - 1]
  }
  return phrases
}

export function memoryQuery(text: string) {
  const query = terms(text)
  let phrases: ReturnType<typeof queryPhrases> | undefined
  function evidence(term: string, value: string) {
    const variants = (phrases ??= queryPhrases(query.normalized)).get(term)
    if (!variants) return 'none'
    if (variants.has(term)) return 'whole'
    for (const phrase of variants) if (value.includes(phrase)) return 'whole'
    return 'partial'
  }
  // Many memories can share the same weak match. Scan the question once
  // for each term and heading condition, never cache across questions.
  const topics = new Map<string, boolean>()
  function topic(term: string, repeated: boolean) {
    const key = repeated ? '#' + term : term
    const known = topics.get(key)
    if (known !== undefined) return known
    const result = focused(query.normalized, term, repeated)
    topics.set(key, result)
    return result
  }
  let matcher: ReturnType<typeof triggerMatcher> | undefined
  function triggered(triggers: string[]) {
    matcher ??= triggerMatcher(text)
    return triggers.some(matcher)
  }
  return { ...query, evidence, topic, triggered }
}

// A lone pair in a long question needs an explicit topic or corroboration.
// Quoting a term also works with infrequent technical words split by the OS.
function focused(text: string, term: string, repeatedTopic: boolean) {
  if (['“”', '「」', '『』', '""', "''"].some(([a, b]) => text.includes(a + term + b))) return true
  for (let i = text.indexOf(term); i !== -1; i = text.indexOf(term, i + 1)) {
    const left = text.slice(Math.max(0, i - 4), i)
    const right = text.slice(i + term.length, i + term.length + 4)
    if (/(关于|有关|针对|围绕)\s*$/u.test(left) && /^(?:的|相关|问题|[\s\p{P}]|$)/u.test(right)) return true
    // A repeated topic can still be embedded in another subject. Look for
    // an unqualified request, a possessive or a question about that topic.
    if (
      repeatedTopic &&
      (!left ||
        /(?:[\s\p{P}的]|多少|哪种|查找|找出|核对|总结|查看|整理|分析|解释|回顾|了解)$/u.test(left) ||
        /^(?:相关|怎么|如何|的)/u.test(right))
    )
      return true
    if (/^(?:分别|处理|采用|确认|之前|之后)$/.test(term)) continue
    // A question about an earlier decision can name a short topic just
    // once. Keep both cues local to the same sentence as the matching word.
    const before = text
      .slice(Math.max(0, i - 24), i)
      .split(/[。！？!?\n]/u)
      .at(-1)!
    const after = text.slice(i + term.length, i + term.length + 16).split(/[。！？!?\n]/u)[0]
    if (!/怎么|如何|多少|什么|哪|谁|是否|为何|吗/.test(before + ' ' + after)) continue
    if (/^的[呢吗]?$/.test(after)) return true
    if (/确认|核实|复核|核对|回忆/.test(before) || /记不清\s*$/.test(left)) return true
    const past = /(?:^|[，,\s])之前|此前|先前|当时|最初|原来|原先|那时|上次/.test(before)
    // 把/将 introduces the object even if the following verb is segmented
    // differently in the saved sentence and in this question.
    if (past && (/^(?:的|了|时|是|由|[\s\p{P}]|$)/u.test(after) || /[，,把将]\s*$/u.test(left))) return true
  }
  return false
}

const indexed = new WeakMap<AssistantMemory, ReturnType<typeof terms>>()
export function relevance(p: OriginProject, memory: AssistantMemory, query: ReturnType<typeof memoryQuery>) {
  let item = indexed.get(memory)
  if (item?.text !== memory.text) {
    item = terms(memory.text)
    indexed.set(memory, item)
  }
  const direct = matchingIdentifiers(query.ids, item.ids, undefined, item.normalized)
  if (direct < 0) return
  const linked = !!memory.origin
  // A phrase replaces lexical matching, never the experiment and source checks.
  const score = memory.triggers
    ? query.triggered(memory.triggers)
      ? Infinity
      : undefined
    : lexicalScore(item, query, linked, direct)
  if (score === undefined) return
  // Sources may rule a candidate out, but never trigger a match or add text to the prompt.
  if (linked && direct < query.ids.size && conflictsWithOrigins(p, memory, query.ids, item.ids)) return
  return { identifiers: direct, score }
}

function lexicalScore(
  item: ReturnType<typeof terms>,
  query: ReturnType<typeof memoryQuery>,
  linked: boolean,
  direct: number,
) {
  const newline = item.normalized.indexOf('\n')
  const heading = linked && newline > 0 ? item.normalized.slice(0, newline) : ''
  let score = 0
  let inHeading = 0
  let match = ''
  const partial: string[] = []
  for (const term of item.words) {
    if (!query.words.has(term)) continue
    if (linked && !direct && pair.test(term)) {
      const evidence = query.evidence(term, item.normalized)
      if (evidence === 'partial') partial.push(term)
      if (evidence !== 'whole') continue
    }
    score++
    if (heading.includes(term)) inHeading++
    match = term
  }
  if (!direct && !score) return
  // A second disjoint term can corroborate a technical phrase split by
  // the tokenizer (测试|集解|封). Never count two overlapping fragments
  // of a single accidental match (训练 and 练集) as separate evidence.
  if (
    linked &&
    !direct &&
    score === 1 &&
    pair.test(match) &&
    (query.words.size >= 6 || partial.length) &&
    !partial.some((term) => [...term].every((char) => !match.includes(char))) &&
    !query.topic(match, !!inHeading && item.normalized.includes(match, newline + 1))
  )
    return
  // Break lexical ties in favor of a topic heading over an incidental cross-reference.
  return score + inHeading / (score + 1)
}
