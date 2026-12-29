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
      ['links', '科研友链', '科研网站'],
    ],
  },
  {
    label: '写作',
    entries: [
      ['translation', '学术翻译', '翻译 translate'],
      ['markdown', 'Markdown 整理', 'md 整理 排版'],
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
  | Exclude<ToolId, 'discover' | 'capture' | 'temporary' | 'global' | 'backup'>
  | 'directory'
const entries = toolGroups.flatMap<Entry>((group) => group.entries)
export const toolLabel = (mode: ToolMode) => entries.find(([id]) => mode === id)?.[1]
export const unavailable = (id: ToolId, blocked: boolean) =>
  blocked && (id === 'backup' || id === 'temporary')
const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

// Never carry the search term, selection, or other project material into a tool.
export function withTools(rows: Result[], query: string): Result[] {
  const term = key(query)
  if (!term) return rows
  const front: { hit: Hit }[] = [],
    tail: { hit: Hit }[] = []
  for (const [tool, title, alias] of entries) {
    if (
      term === '工具' ||
      key(title).includes(term) ||
      alias.split(' ').some((part) => key(part).includes(term))
    ) {
      const hit: Hit = { tool, title, tab: 'tools', category: '工具' }
      ;(key(title) === term ? front : tail).push({ hit })
    }
  }
  return front.length || tail.length ? [...front, ...rows, ...tail] : rows
}
