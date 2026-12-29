import type { Result } from '../search/continuation'
import type { Hit } from '../workspace/shared'
export const toolGroups = [
  {
    label: '检索',
    entries: [
      ['discover', '论文检索', '文献检索 搜论文'],
      ['github', 'GitHub 项目', 'github 仓库 代码'],
      ['venue', '刊会查询', '刊会目录 期刊 会议 dblp'],
      ['patent', '专利检索', '专利 patent'],
    ],
  },
  {
    label: '写作',
    entries: [
      ['translation', '学术翻译', '翻译 translate'],
      ['markdown', 'Markdown 整理', 'md 整理 排版'],
      [
        'plots',
        '绘图',
        '科研绘图 画图 科研作图 科研制图 框架图 动机图 数据图 图表 数据可视化 plot chart 折线图 散点图 柱状图 直方图 箱线图 误差线',
      ],
      ['check', '文稿校验', '文档校验 核对引用'],
      ['slides', '生成 PPT', '幻灯片 powerpoint pptx'],
    ],
  },
  {
    label: '资料',
    entries: [
      ['capture', '快速摘录', '网页摘录 截图'],
      ['temporary', '临时阅读', '打开文件'],
      ['global', '全部文献', '全局文献库'],
      ['package', '导出研究资料', '导出项目'],
      ['verify', '核对资料包', '检查资料包'],
      ['backup', '备份与恢复', '备份 恢复 webdav'],
    ],
  },
] as const
type Entry = (typeof toolGroups)[number]['entries'][number]
export type ToolId = Entry[0]
export type ToolMode =
  | Exclude<ToolId, 'discover' | 'capture' | 'temporary' | 'global' | 'backup' | 'plots'>
  | 'directory'
const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

// Executable skills are registered locally. User templates only contain text.
export const actionSkills = toolGroups.flatMap(({ label, entries }) =>
  entries.map(([id, name, aliases]) => ({
    id,
    name,
    group: label,
    terms: [name, ...aliases.split(' ')].map(key),
  })),
)
export type ActionSkill = (typeof actionSkills)[number]

export const toolLabel = (mode: ToolMode) => actionSkills.find(({ id }) => mode === id)?.name
export const unavailable = (id: ToolId, blocked: boolean) =>
  blocked && (id === 'backup' || id === 'temporary')

export function matchingActions(query: string) {
  const term = key(query)
  if (!term || term === '技能' || term === '内置技能') return actionSkills
  return actionSkills.filter(({ group, terms }) => group === term || terms.some((t) => t.includes(term)))
}

// A mention is a shortcut, never permission to run a skill or send the draft.
export function suggestedAction(prompt: string) {
  const text = key(prompt)
  if (!text) return
  const matches = actionSkills.filter(({ name }) => text.includes(key(name)))
  return matches.length === 1 ? matches[0] : undefined
}

// Search result actions never pass on the query or selected material.
export function withTools(rows: Result[], query: string): Result[] {
  const term = key(query)
  if (!term) return rows
  const front: { hit: Hit }[] = [],
    tail: { hit: Hit }[] = []
  const actions = matchingActions(query)
  if (!actions.length) return rows
  for (const { id, name } of actions) {
    const hit: Hit = { tool: id, title: name, tab: 'home', category: '内置技能' }
    ;(key(name) === term ? front : tail).push({ hit })
  }
  // Skills that open a workspace page already provide the same destination.
  const matches = rows.filter(({ hit }) => hit.category !== '前往' || !actions.some(({ id }) => id === hit.tab))
  return [...front, ...matches, ...tail]
}
