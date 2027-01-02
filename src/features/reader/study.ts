import { guidePrompt, parseGuide } from './guide/guide'
import { transcript } from './guide/paragraph'
import type { StudyRecord, AssistantMaterial, Source, StudyTarget } from '../../shared/model'

export const tasks = ['精读', '翻译', '复现提纲', '架构图解'] as const
export type Task = (typeof tasks)[number]
// Bound a single grant. The reader and both tool surfaces use the same PDF page numbers.
export const maxStudyPages = 64
export const validStudyRange = (start: number, count: number, total = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(start) &&
  start > 0 &&
  Number.isSafeInteger(count) &&
  count > 0 &&
  count <= maxStudyPages &&
  start + (count - 1) <= total

export type StudyOptions = {
  task?: Task
  language?: string
  scope?: 'auto' | 'current' | 'full' | 'range'
  start?: number
  count?: number
}

export function studyTarget(
  paperId: string,
  page: number,
  total: number,
  { task = '精读', language, scope = 'auto', start, count }: StudyOptions = {},
): StudyTarget {
  if (!paperId || !tasks.includes(task) || !Number.isSafeInteger(total) || total < 1)
    throw Error('文献或研读任务无效。')
  if (language !== undefined && (task !== '翻译' || !language.trim() || language.length > 80))
    throw Error('仅翻译任务可以指定目标语言。')
  if (scope !== 'range' && (start !== undefined || count !== undefined))
    throw Error('指定页码时请使用自定义范围。')
  if (scope === 'auto' && (task === '翻译' || task === '架构图解')) scope = 'current'
  if (scope === 'current') {
    start = page
    count = 1
  } else if (scope === 'full' || (scope === 'auto' && total <= maxStudyPages)) {
    start = 1
    count = total
  } else if (scope === 'auto') {
    start = page
    count = Math.min(maxStudyPages, total - page + 1)
  }
  if (!start || !count || !validStudyRange(start, count, total))
    throw Error('请选择有效的页码范围，每次最多 ' + maxStudyPages + ' 页。')
  if (task === '架构图解' && count !== 1) throw Error('架构图解限一页。')
  return { paperId, task, start, count, ...(task === '翻译' && { language: language?.trim() ?? '中文' }) }
}

export function studyPrompt(task: Task, language = '中文', page = 1) {
  switch (task) {
    case '架构图解':
      return guidePrompt(page, 'file', '')
    case '精读':
      return '精读指定页的原文。先用一句话说明研究问题和主要发现，再梳理已有方法的不足、核心思路、方法的输入输出、关键步骤、实验对照和局限。用具体数据说明证据，区分作者结论和你的分析。每项依据标明 PDF 第 n 页。遇到定理或有条件的结论，逐条核对前文假设及适用范围，分别注明主张和前提所在页，超出已读范围的条件标为待核实。仅讨论有原文支持的内容，不把图中零散标签当作正文。'
    case '翻译':
      return (
        '按 PDF 页码逐段翻译为' +
        language +
        '。保留标题、公式、数字和引文编号。专业术语首次出现时附原文，标出无法辨认的内容。' +
        '按材料顺序逐页输出，每页译文前单独一行写【第 n 页】，将 n 替换为 PDF 实际页码。每页只标一次，第一处页码前不加说明。'
      )
    case '复现提纲':
      return '根据指定页的原文列出实验复现提纲。按执行顺序整理数据与划分、环境、预处理、模型输入输出、训练参数、对照和评价指标。逐项标明 PDF 第 n 页。区别论文报告值与建议验证步骤，原文未说明的条件单列为待确认项。'
  }
}

export function readingMaterial(title: string, source: Source, text = source.quote): AssistantMaterial {
  return { label: (title.trim() || '文献') + ' · 第 ' + source.page + ' 页', text, source }
}

// Never guess a page boundary from paragraph breaks or a number in prose.
// Multi-page analysis and malformed translations remain intact as one range.
export function studySections(record: StudyRecord): string[] | undefined {
  const { text, start, count, task } = record
  if (task !== '翻译') return count === 1 ? [text] : undefined
  const lines = text.trim().split(/\r\n?|\n/)
  const parts: string[] = []
  for (const line of lines) {
    const marker = /^【第\s*([1-9]\d*)\s*页】$/.exec(line.trim())
    if (marker) {
      if (Number(marker[1]) !== start + parts.length || parts.length >= count) return
      parts.push('')
    } else {
      if (/【\s*第/.test(line)) return
      if (!parts.length) return count === 1 && !/【\s*第/.test(text) ? [text] : undefined
      parts[parts.length - 1] += line + '\n'
    }
  }
  if (parts.length !== count || parts.some((part) => !part.trim())) return
  return parts.map((part) => part.trim())
}

// Both Vell and external agents persist the validated result, never the PDF text or a rendered page.
export function studyRecord(
  target: StudyTarget,
  answer: string,
  id: string,
  model?: string,
  created = Date.now(),
): StudyRecord {
  const record = { ...target, id, model, created, text: answer }
  if (!answer.trim()) throw Error('未收到研读结果。')
  if (target.task === '翻译' && !studySections(record))
    throw Error('译文缺页或页码顺序不符，未保存。请重新研读。')
  if (target.task !== '架构图解') return record
  if (target.count !== 1) throw Error('架构图解限一页。')
  const guide = parseGuide(answer, true)
  for (const node of guide.nodes) {
    if (node.evidence.some((item) => item.kind === 'figure'))
      throw Error('图解引用了未经核对的图像，请根据正文和图注重新生成。')
    delete node.bbox
  }
  const data = JSON.stringify(guide)
  if (data.length > 650000) throw Error('图解过大，无法保存。')
  return {
    ...record,
    text: transcript(guide),
    figure: { data, rect: { x: 0, y: 0, w: 1, h: 1 }, origin: 'page' },
  }
}
