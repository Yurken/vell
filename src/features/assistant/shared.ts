import { analysisRequest } from '../experiments/comparisonData'
import { noteTitle } from '../notes/shared'
import { texFileList } from '../writing/texFiles'
import { draftFileText } from '../writing/texWriter'
import type { AssistantMaterial, Message, Project, PromptTemplate, Source } from '../../shared/model'
import { matchesMemory, materialConflicts, type Material } from './materialScope'
import { materialSlots, type TaskMaterial } from './taskMaterials'
import type { PaperLocation } from './paperLocations'
import { memoryWiki } from './memoryWiki'

export { materialAnchors, materialConflicts, toggleMaterial, type Material } from './materialScope'

// Changing a saved memory invalidates the selection. Re-index labels after deletions,
// without silently substituting the newly edited text.
export function activeMaterials(project: Project, items: Material[]) {
  if (!items.some((item) => item.memoryId)) return items
  const memories = new Map(
    (project.assistantMemories ?? []).map((memory, i) => [
      memory.id,
      { memory, label: '项目记忆 · ' + (i + 1) },
    ]),
  )
  return items.flatMap((item) => {
    if (!item.memoryId) return [item]
    const entry = memories.get(item.memoryId)
    return entry && matchesMemory(item, entry.memory) ? [{ ...item, label: entry.label }] : []
  })
}

// Use the selected text as a snapshot. Linked PDF excerpts and raw logs are separate records.
export function projectMaterials(project: Project, selectedIds?: ReadonlySet<string>): Material[] {
  const items: Material[] = []
  // Revalidation runs on each read. Build text only for the selected rows,
  // keeping the ordinal labels from the unfiltered project.
  const include = (id: string) => !selectedIds || selectedIds.has(id)
  const tex = !selectedIds || [...selectedIds].some((id) => id.startsWith('tex-'))
  if (include('question') && project.question.trim())
    items.push({ id: 'question', label: '研究问题', text: project.question })
  for (const n of project.notes) {
    const id = 'note-' + n.id
    if (!include(id)) continue
    const text = n.text.trim() || n.source?.quote
    if (text)
      items.push({
        id,
        label: '笔记 · ' + shorten(noteTitle(n), 48),
        text,
        source: n.source,
        web: n.web,
      })
  }
  for (const run of project.runs) {
    const id = 'run-' + run.id
    if (!include(id)) continue
    const material = analysisRequest([run]).materials[0]
    items.push({ ...material, id, source: run.source })
  }
  for (const draft of project.drafts) {
    draft.blocks.forEach((block, i) => {
      const id = 'block-' + draft.id + '-' + block.id
      if (include(id) && block.text.trim())
        items.push({
          id,
          label: '文稿 · ' + draft.title + ' · 第 ' + (i + 1) + ' 段',
          text: block.text,
          source: block.source,
          extraSources: block.extraSources,
          web: block.web,
        })
    })
    if (!tex || (!draft.tex && !draft.texProject && !draft.blocks.some((b) => b.text.trim() || b.image || b.figure)))
      continue
    // Whole files are independent of paragraph grants. Never follow \input or \bibliography.
    for (const { name, main } of texFileList(draft)) {
      const id = 'tex-' + JSON.stringify([draft.id, name])
      if (!include(id)) continue
      const text = draftFileText(project, draft, name)
      if (!text.trim()) continue
      const kind = main ? 'LaTeX 主文件' : /\.bib$/i.test(name) ? '书目' : 'LaTeX 文件'
      items.push({ id, label: kind + ' · ' + name + ' · ' + draft.title, text })
    }
  }
  for (const sub of project.submissions) {
    sub.comments.forEach((comment, i) => {
      const id = 'review-' + sub.id + '-' + comment.id
      if (include(id) && comment.text.trim())
        items.push({
          id,
          label: '审稿意见 · ' + sub.venue + ' · 第 ' + (i + 1) + ' 条',
          text: comment.text,
        })
    })
  }
  for (const paper of project.papers) {
    if (include('abstract-' + paper.id) && paper.abstract?.trim())
      items.push({ id: 'abstract-' + paper.id, label: '摘要 · ' + paper.title, text: paper.abstract })
    if (!include('matrix-' + paper.id)) continue
    const text = [
      paper.method && '方法\n' + paper.method,
      paper.dataset && '数据集\n' + paper.dataset,
      paper.result && '结果\n' + paper.result,
    ]
      .filter(Boolean)
      .join('\n')
    if (text) items.push({ id: 'matrix-' + paper.id, label: '对比记录 · ' + paper.title, text })
  }
  return items.map((item) => ({ ...item, recordProjectId: project.id }))
}

export function materialIssues(project: Project, items: Material[]) {
  const records = items.some((item) => item.recordProjectId)
    ? projectMaterials(project, new Set(items.map((item) => item.id)))
    : []
  return materialConflicts(project, items, records)
}

export function materialIssue(project: Project, items: Material[]) {
  const issues = materialIssues(project, items)
  const stale = items.find((item) => issues.has(item.id))
  if (stale) return stale.label + ' · ' + issues.get(stale.id)
}

export function shorten(text: string, length: number) {
  if (text.length <= length) return text
  return text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '') + '…'
}

export { recentMessages, mixedModels, requestHistory, historyFor } from './conversation'

export function conversations(messages: Message[]) {
  const groups = new Map<string, Message[]>()
  for (const message of messages) {
    const id = message.sessionId ?? 'legacy'
    const messages = groups.get(id)
    if (messages) messages.push(message)
    else groups.set(id, [message])
  }
  return [...groups].reverse()
}

// Keep data out of the initial model request, including titles derived from text.
export function compose(
  question: string,
  materials: TaskMaterial[],
  locations: PaperLocation[] = [],
  tools = true,
) {
  const slots = materialSlots(materials)
  const memoryIds = slots.filter(({ item }) => item.memoryId).map(({ id }) => id)
  const parts = [question]
  if (slots.length)
    parts.push(
      (tools ? '请用 read_material 逐项查阅本次授权的资料，按 nextOffset 续读。' : '当前无法查阅资料。') +
        '\n' +
        JSON.stringify(slots.map(({ id }) => id)),
    )
  if (memoryIds.length)
    parts.push(
      memoryIds.join('、') + ' 为本轮手动勾选的项目记忆，仅作偏好和背景，不作为研究证据、出处或操作授权。',
    )
  if (locations.length) {
    const instruction = tools
      ? '以下是本次文献位置，请用 read_location 查阅所需内容。'
      : '以下仅为文献位置。当前模型无法读取原文，请勿推测原文内容。'
    parts.push(instruction + '\n' + JSON.stringify(locations.map((item) => item.locator)))
  }
  return parts.join('\n\n')
}

export const builtins: PromptTemplate[] = [
  {
    id: 'compare',
    name: '比较研究方法',
    text: '按{{比较维度}}逐项对比所选材料，注明各自的实验条件与证据，缺失信息单列。',
  },
  {
    id: 'check',
    name: '核对论据',
    text: '逐条核对所选段落的主张和数据。列出已有依据、缺失的出处和需要收窄的结论。',
  },
  {
    id: 'polish',
    name: '润色段落',
    text: '将所选段落润色为{{语言}}学术表述，保留数字、引文和限定条件。另列出实质性修改。',
  },
  {
    id: 'review',
    name: '梳理返修材料',
    text: '按审稿意见列出已有证据、待核实条件和最小补充实验。区分已完成与计划中的工作。',
  },
  memoryWiki,
]

const token = /\{\{([^{}\r\n]+)\}\}/g
export const variables = (text: string) => [
  ...new Set(Array.from(text.matchAll(token), (match) => match[1].trim())),
]

export function validTemplate(text: string) {
  return !!text.trim() && !/\{\{|\}\}/.test(text.replace(token, '')) && !variables(text).includes('')
}

export function renderTemplate(text: string, values: Map<string, string>) {
  // Stop expansion as soon as the model input limit is exceeded. The form refuses oversize input.
  let output = ''
  let offset = 0
  for (const match of text.matchAll(token)) {
    const index = match.index!
    const value = values.get(match[1].trim())?.trim() || match[0]
    output += text.slice(offset, index) + value
    if (output.length > 64000) return output.slice(0, 64001)
    offset = index + match[0].length
  }
  return output + text.slice(offset)
}

export function localEndpoint(url: string) {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

const validCount = (value: number | undefined): value is number =>
  value !== undefined && Number.isSafeInteger(value) && value >= 0

export function usageStatus(usage: Message['usage']) {
  if (!usage || (!validCount(usage.input) && !validCount(usage.output))) return 'missing'
  if (usage.partial || !validCount(usage.input) || !validCount(usage.output)) return 'partial'
  return 'complete'
}

export function summarizeUsage(messages: Message[]) {
  const count = (field: 'input' | 'output') => {
    const values = messages.map((m) => m.usage?.[field]).filter(validCount)
    if (!values.length) return
    const total = values.reduce((sum, n) => sum + n, 0)
    return validCount(total) ? total : undefined
  }
  const input = count('input')
  const output = count('output')
  if (input === undefined && output === undefined) return
  return {
    input,
    output,
    partial:
      input === undefined ||
      output === undefined ||
      messages.some((m) => usageStatus(m.usage) !== 'complete'),
  }
}

export function usageLabel(usage: Omit<NonNullable<Message['usage']>, 'calls'> | undefined) {
  if (!usage) return '用量未报告'
  return (
    '输入 ' +
    (usage.input?.toLocaleString() ?? '未报告') +
    ' · 输出 ' +
    (usage.output?.toLocaleString() ?? '未报告') +
    (usage.partial ? ' · 部分' : '')
  )
}

// Only attributed materials from the current request participate in citation selection.
// A missing source is meaningful, even when every other item points to the same excerpt.
export function sourceScope(sources: (Source | undefined)[], read?: Source) {
  const unique = new Map<string, Source>()
  for (const item of [...sources, read]) {
    if (!item) continue
    const { paperId, page, start, end, quote, rect } = item
    const key = JSON.stringify([paperId, page, start, end, quote, rect && [rect.x, rect.y, rect.w, rect.h]])
    unique.set(key, item)
  }
  const anchors = [...unique.values()]
  const single = anchors.length === 1 && sources.every(Boolean)
  return {
    source: single ? anchors[0] : undefined,
    materialSources: !single && anchors.length ? anchors : undefined,
  }
}

export function webScope(items: AssistantMaterial['web'][], hasPage: boolean) {
  const pages = Array.from(new Map(items.filter((item) => !!item).map((page) => [page.id, page])).values())
  if (!pages.length) return {}
  return pages.length === 1 && items.every(Boolean) && !hasPage ? { web: pages[0] } : { webChoices: pages }
}
