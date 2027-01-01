import { identifierSpans, normalizeIdentifiers } from '../search/identifiers'
import { measurementSpans } from '../search/measurements'
import { screened } from './projectRecords'

export const maxMemoryTriggers = 8
export const minTriggerLength = 2
export const maxTriggerLength = 80

export function sensitive(text: string) {
  return screened(text) !== text || /(?:密钥|密码|口令)\s*(?:是|为|：)\s*\S/.test(text)
}

export function normalizeTrigger(value: string) {
  return normalizeIdentifiers(value).trim().replace(/\s+/gu, ' ')
}

function checkTriggers(value: unknown): string[] | string {
  if (!Array.isArray(value) || !value.length || value.length > maxMemoryTriggers)
    return '请填写 1 至 8 个触发短语。'
  const seen = new Set<string>()
  for (const raw of value) {
    if (
      typeof raw !== 'string' ||
      raw.length > maxTriggerLength ||
      raw.trim() !== raw ||
      Array.from(raw).length < minTriggerLength ||
      /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(raw) ||
      !/[\p{L}\p{N}]/u.test(raw)
    )
      return '每个触发短语需为 2 至 80 个字符，包含文字或数字，不能有换行或首尾空格。'
    const normalized = normalizeTrigger(raw)
    if (sensitive(raw) || sensitive(normalized)) return '触发短语可能包含密码或密钥，请移除后再保存。'
    if (seen.has(normalized)) return '触发短语重复，请合并相同的短语。'
    seen.add(normalized)
  }
  return value
}

export function isStoredTriggers(value: unknown): value is string[] {
  return Array.isArray(checkTriggers(value))
}

// Omission preserves settings on edit. Only an explicit empty list or
// changing the recall mode clears the phrase restriction.
export function requestedTriggers(recall: string, input: unknown, previous?: string[]) {
  if (input === undefined && recall !== 'relevant') return
  if (Array.isArray(input) && !input.length) return
  const next = input === undefined ? previous : input
  if (next === undefined) return
  if (recall !== 'relevant') throw Error('仅「相关时使用」的记忆可设置触发短语。')
  const checked = checkTriggers(next)
  if (typeof checked === 'string') throw Error(checked)
  return [...checked]
}

export function sameTriggers(a?: string[], b?: string[]) {
  return a === b || (!!a && a.length === b?.length && a.every((term, i) => term === b[i]))
}

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
const word = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{M}_]+/gu

// Compute boundaries once per question, even when several memories share
// a phrase. Never build a regex out of user-provided text.
function blockedCuts(text: string) {
  const cuts = new Uint8Array(text.length + 1)
  for (const part of text.matchAll(word)) cuts.fill(1, part.index + 1, part.index + part[0].length)
  for (const { start, end } of identifierSpans(text)) cuts.fill(1, start + 1, end)
  for (const { start, end } of measurementSpans(text)) cuts.fill(1, start + 1, end)
  if (/\p{Script=Han}/u.test(text)) {
    for (const { segment, index } of segmenter.segment(text)) {
      if (/^\p{Script=Han}+$/u.test(segment)) cuts.fill(1, index + 1, index + segment.length)
    }
  }
  return cuts
}

export function triggerMatcher(question: string) {
  const text = normalizeTrigger(question)
  let cuts: Uint8Array | undefined
  const cache = new Map<string, boolean>()
  function contains(term: string) {
    for (let start = text.indexOf(term); start >= 0; start = text.indexOf(term, start + 1)) {
      cuts ??= blockedCuts(text)
      if (!cuts[start] && !cuts[start + term.length]) return true
    }
    return false
  }
  return (raw: string) => {
    const term = normalizeTrigger(raw)
    if (!term) return false
    const known = cache.get(term)
    if (known !== undefined) return known
    const result = contains(term)
    cache.set(term, result)
    return result
  }
}
