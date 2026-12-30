import type { Args, Tool } from '../mcp/access'

const groups: [string, RegExp][] = [
  [
    '文献 论文 阅读 文献库 library pdf',
    /paper|pdf|study|annotation|topic|candidate|reference|matrix|line_translation/,
  ],
  ['原位翻译 原位切换 选区翻译 逐行翻译 原位译文', /line_translation/],
  ['笔记 notes', /note|memory|memories|capture/],
  ['绘图 绘画 图表 框架图 画布 plots', /visual|diagram|plot/],
  ['多光标 多鼠标 可视化 并行 绘图 回放 cursors', /_diagram$/],
  ['实时 分批 逐步 边画 live stream', /stream_diagram$/],
  ['思维导图 脑图 mindmap', /visual|mindmap/],
  ['对话 助手 进度 history', /history|messages|resume_task|task_progress|model|template|memor|codex/],
  ['编程 会话 运行实验 代码 右栏 coding chat', /codex/],
  ['实验 experiments', /run|metric|outcome|code|git_/],
  ['Git 仓库 代码 源代码管理 版本控制 git repository', /git_/],
  ['文稿 写作 writing', /draft|paragraph|citation|word|slides|markdown/],
  ['投稿 submission', /submission|venue|review/],
  ['计划 plan', /plan|evidence/],
  ['项目 project', /project|backup|package/],
]
export function filterActions<T extends Tool>(
  tools: T[],
  args: Args,
  title: (t: T) => string = (t) => t.description,
) {
  const terms = [args.module, args.query].flatMap((v) => {
    if (v === undefined) return []
    if (typeof v !== 'string' || v.length > 100 || !v.trim())
      throw Error('请提供 1 到 100 字的模块名或关键词。')
    return v.toLowerCase().trim().split(/\s+/)
  })
  if (!terms.length) return tools
  return tools.filter((t) => {
    const tags = groups.filter(([, pattern]) => pattern.test(t.name)).map(([label]) => label)
    const text = [t.name, title(t), t.description, ...tags].join(' ').toLowerCase()
    return terms.every((k) => text.includes(k))
  })
}
