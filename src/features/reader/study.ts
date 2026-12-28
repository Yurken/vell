import type { AssistantMaterial, Source } from '../../shared/model'

export const tasks = ['精读', '翻译', '复现提纲'] as const
export type Task = (typeof tasks)[number]
export const maxStudyPages = 6

export function studyPrompt(task: Task, language: string) {
  switch (task) {
    case '精读':
      return '精读所附原文，概括研究问题、论证思路和关键证据。逐项标明 PDF 页码，区分作者的结论和你的分析，说明仍待验证的假设。'
    case '翻译':
      return (
        '按 PDF 页码逐段翻译为' +
        language +
        '。保留标题、公式、数字和引文编号。专业术语首次出现时附原文，标出无法辨认的内容。'
      )
    case '复现提纲':
      return '根据所附原文列出实验复现提纲，涵盖数据、环境、步骤、参数、对照和评价指标。逐项标明 PDF 页码，原文未说明的条件单列为待确认项。'
  }
}

export function readingMaterial(title: string, source: Source, text = source.quote): AssistantMaterial {
  return { label: (title.trim() || '文献') + ' · 第 ' + source.page + ' 页', text, source }
}

export async function studyPages(
  start: number,
  count: number,
  total: number,
  read: (page: number) => Promise<string>,
) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(count) ||
    start < 1 ||
    count < 1 ||
    count > maxStudyPages ||
    start + count - 1 > total
  )
    throw new Error('请选择有效的页码范围。')
  return Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const page = start + i
      const text = await read(page).catch(() => {
        throw new Error('无法读取第 ' + page + ' 页，请调整范围。')
      })
      if (!text.trim()) throw new Error('第 ' + page + ' 页没有可选文字，请调整范围。')
      return { page, text }
    }),
  )
}
