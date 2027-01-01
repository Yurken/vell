import type { AssistantMemory } from '../../shared/model'
import { identifierSpans, normalizeIdentifiers } from '../search/identifiers'
import { measurementKey, measurementSpans } from '../search/measurements'
import { memoryOrigins, originState, type OriginProject } from './memoryOrigin'

// Recognize the metric before looking for IDs and numbers. F1, ROUGE-2
// and the K of Hits@K are part of a name. A Chinese name can touch an ID.
const metrics: Record<string, string[]> = {
  Hits: ['hit', 'hit rate', 'hit ratio', '命中率'], MRR: ['mean reciprocal rank', '平均倒数排名'], MR: ['mean rank', '平均排名'],
  MAP: ['mean average precision'], NDCG: [], Precision: ['精确率', '查准率'], Recall: ['召回率', '查全率'],
  F1: ['f1 score'], ACC: ['accuracy', '准确率', '正确率'], AUC: [], AUROC: ['roc auc', 'auc roc'], AUPRC: ['pr auc', 'auc pr'],
  MAE: ['mean absolute error', '平均绝对误差'], RMSE: ['root mean squared error', '均方根误差'],
  MSE: ['mean squared error', '均方误差'], MAPE: ['mean absolute percentage error', '平均绝对百分比误差'],
  Bias: ['平均偏差'], 'Error rate': ['错误率', '差错率'], WER: ['word error rate', '词错误率'], CER: ['character error rate', '字错误率'],
  Loss: ['损失'], PPL: ['perplexity', '困惑度'], BLEU: [], ROUGE1: ['rouge 1'], ROUGE2: ['rouge 2'], ROUGEL: ['rouge l'],
  'Batch size': ['批量大小', '批大小'], LR: ['learning rate', '学习率'], Dropout: ['dropout rate', '丢弃率'],
  'Weight decay': ['权重衰减'], Latency: ['延迟', '时延', '延时'], Throughput: ['吞吐量', '吞吐率'],
  Runtime: ['run time', 'duration', 'elapsed time', 'time', '时间', '耗时', '用时', '时长'],
}
const compact = (s: string) => s.replace(/[ _-]/g, '')
const aliases = new Map<string, string>()
const english: string[] = []
const chinese: string[] = []
for (const [name, variants] of Object.entries(metrics)) {
  for (const spelling of [name.toLowerCase(), ...variants]) {
    aliases.set(compact(spelling), name)
    if (/^[a-z]/.test(spelling)) english.push(spelling.replaceAll(' ', '[ _-]?'))
    else chinese.push(spelling)
  }
}
const longestFirst = (names: string[]) => names.sort((a, b) => b.length - a.length).join('|')
const words = '(?<![a-z0-9_])(?:' + longestFirst(english) + ')(?![a-z0-9_])'
const metric = new RegExp('(' + words + '|' + longestFirst(chinese) + ')(?:\\s*@\\s*(\\d+))?', 'g')

const uncertain = /[?~≈<>≤≥±]|预计|预期|期望|目标|假设|计划|约为|大约|左右|可能|未确认|错误(?!率)|作废|旧值|过时|废弃|过期|并非|不是|基线|文献|引用|原文|论文/
const indirect = /\b(?:target|expected|estimated|estimate|approx|approximately|about|around|old|obsolete|outdated|invalid|not|should|baseline|vs|paper|cited|cites|reference)\b/
const comparison = /至少|至多|最多|最少|超过|低于|高于|大于|小于|不超|上限|下限|上界|下界|提升|下降|\b(?:above|below|between|at least|at most|more than|less than|up to|increase|decrease|delta|threshold)\b|\b(?:under|over)\s*[+.-]?\d/

// Strip grammatical links, not arbitrary text between a metric and value.
// Unknown conditions, names, stages and units stay in the comparison key.
function conditions(text: string) {
  return text
    .replace(/\b(test|validation|train(?:ing)?)[ _-](?:set|split)\b/g, ' $1 ')
    .replace(/测试集?|\btest\b/g, ' test ').replace(/验证集?|\b(?:val|validation)\b/g, ' validation ')
    .replace(/训练[集时]?|\b(?:train|training)\b/g, ' training ').replace(/推理时?/g, ' inference ')
    .replace(/初始/g, ' initial ').replace(/最终/g, ' final ')
    .replace(/(?:随机)?种子|\b(?:random )?seed\b/g, ' seed ')
    .replace(/毫秒|\bmilliseconds?\b/g, ' ms ').replace(/秒|\bseconds?\b/g, ' s ')
    .replace(/分钟|\bminutes?\b/g, ' min ').replace(/小时|\bhours?\b/g, ' h ')
    .replace(/\b(?:achieved|recorded|obtained|yielded|gave|has|had|with|got)\s+an?\b/g, ' ')
    .replace(/\b(?:the|on|for|of|in|at|is|was|are|were|and|to|as|equals?|has|had|with|run|trial|experiment|under|during)\b/g, ' ')
    .replace(/\b(?:observed|measured|actual|recorded|achieved|obtained|yielded|gave|got|reached|scored?|results?|value|set|used|stood)\b/g, ' ')
    .replace(/(?:实验|试验|实测|实际|测得|测量|记录|结果|显示|达到|取得|得到|录得|设置?|取值|分数|得分|等于|采用|使用|为|是|值|的|在|上|了)/g, ' ')
    .replace(/[\s,=:、()[\]{}]+/g, ' ').trim()
}

// Compare decimal coefficients without floating-point rounding. Retrieval
// still uses the exact written precision, including percent signs.
function scalar(raw: string) {
  if (raw.length > 128) return
  const match = /^([+-]?)(\d*)(?:\.(\d+))?(?:e([+-]?\d{1,5}))?([%‰‱]?)$/.exec(measurementKey(raw))
  if (!match) return
  const [, sign, integer, decimal = '', exponent, unit] = match
  const digits = (integer + decimal).replace(/^0+/, '')
  const base = digits.replace(/0+$/, '')
  const scale = Number(exponent ?? 0) - decimal.length + digits.length - base.length
  return { value: base ? (sign === '-' ? '-' : '') + base + 'e' + scale : '0', unit }
}

type Claim = { key: string; name: string; value: string }

const slot = '\ufffc'
const dimension = /(?:\b(?:seed|epoch|step|fold)|种子|轮次|折)\s*[:=_-]?\s*$/

function extract(line: string): Claim[] {
  if (line.includes(slot) || line.includes('://') || uncertain.test(line) || indirect.test(line) || comparison.test(line)) return []
  const labels: string[] = []
  const ranked = line.replace(/\btop[ _-]?(\d+)[ _-]?(acc(?:uracy)?\b|准确率)/g, '$2@$1')
  const sentence = ranked.replace(metric, (_, label: string, k?: string) => {
    labels.push(aliases.get(compact(label))! + (k ? '@' + k : ''))
    return slot
  })
  if (!labels.length) return []

  const ids = [...identifierSpans(sentence)].filter(({ start, end }) =>
    !/^(?:seed|epoch|step|fold)[-_]?\d+$/.test(sentence.slice(start, end)))
  if (ids.length !== 1) return []
  const [{ start, end }] = ids
  const subject = sentence.slice(start, end).replace(/^([a-z]+)[-_]/, '$1').replaceAll('_', '-')
  const parts = (sentence.slice(0, start) + ' ' + sentence.slice(end).replace(/^['’]s\b/, '')).split(slot)
  const values: { name: string; value: string; unit: string }[] = []
  // A following number belongs only to the preceding metric. Accept a
  // leading number ("achieved 92% accuracy") for a single metric only.
  for (const [index, part] of parts.entries()) {
    for (const span of measurementSpans(part)) {
      // Seed and epoch numbers belong to the comparison key. Reject
      // any remaining extra numbers (ranges, comparisons or lists).
      if (dimension.test(part.slice(Math.max(0, span.start - 32), span.start))) continue
      const position = index === 0 ? 0 : index - 1
      if (position !== values.length) return []
      const before = part.slice(0, span.start)
      const after = part.slice(span.end)
      if (index === 0) {
        if (labels.length !== 1 || conditions(after)) return []
      } else if (conditions(before) && !/(?:[:=为是]|达到|等于|\b(?:was|is|of|reached|equals))\s*$/.test(before)) return []
      if (/^\s*(?:[-+×/]|至|到|\.\d|,\d)/.test(after)) return []
      const amount = scalar(part.slice(span.start, span.end))
      if (!amount) return []
      values.push({ name: labels[position], ...amount })
      parts[index] = before + ' ' + after
    }
  }
  if (values.length !== labels.length) return []
  const qualifier = conditions(parts.join(' '))
  // Only a common prefix can qualify a list. Never pool the conditions
  // of "test MRR …, validation NDCG …" across the two measurements.
  if (qualifier && labels.length > 1 && (conditions(parts.slice(1).join(' ')) || new Set(labels).size !== labels.length)) return []
  return values.map(({ name, value, unit }) =>
    ({ key: JSON.stringify([subject, qualifier, name, unit]), name, value }))
}

function claims(text: string) {
  return normalizeIdentifiers(text).replace(/[*\x60]/g, '').split(/[\r\n;。!]+|\.(?=\s|$)/).flatMap(extract)
}

const parsed = new WeakMap<AssistantMemory, { text: string; rows: Claim[] }>()

// Never infer a value from an unselected part of the document. Only compare
// an approved excerpt to its own memory, not to unrelated saved statements.
export function conflictingMetrics(p: OriginProject, enabled: AssistantMemory[]) {
  const groups = new Map<string, { value: string; name: string; ids: Set<string>; differs: boolean }>()
  const flags = new Map<string, Set<string>>()
  function flag(id: string, name: string) {
    const labels = flags.get(id) ?? new Set<string>()
    labels.add(name)
    flags.set(id, labels)
  }
  for (const memory of enabled) {
    const { id, text } = memory
    let cached = parsed.get(memory)
    if (cached?.text !== text) {
      cached = { text, rows: claims(text) }
      parsed.set(memory, cached)
    }
    if (!cached.rows.length) continue
    for (const { key, name, value } of cached.rows) {
      const group = groups.get(key) ?? { value, name, ids: new Set<string>(), differs: false }
      group.ids.add(id)
      group.differs ||= value !== group.value
      groups.set(key, group)
    }
    if (!memory.origin) continue
    const own = new Map(cached.rows.map((row) => [row.key, row.value]))
    for (const origin of memoryOrigins(memory)) {
      const { quote } = originState(p, origin)
      if (!quote) continue
      for (const { key, name, value } of claims(quote))
        if (own.has(key) && own.get(key) !== value) flag(id, name)
    }
  }
  for (const { name, ids, differs } of groups.values())
    if (differs) for (const id of ids) flag(id, name)
  return new Map([...flags].map(([id, names]) => [id, [...names].sort()]))
}
