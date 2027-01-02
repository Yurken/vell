import type { Args, Tool } from '../mcp/access'

const groups: [string, RegExp][] = [
  [
    '软件更新 应用更新 检查更新 增量更新 差分补丁 更新包 下载大小 升级 设置 关于 版本 Release',
    /check_update$/,
  ],
  [
    '文献 论文 阅读 文献库 library pdf',
    /paper|pdf|study|annotation|topic|candidate|reference|matrix|line_translation/,
  ],
  ['研读 精读 翻译 复现提纲 架构图解', /study|studies/],
  ['原位翻译 原位切换 选区翻译 逐行翻译 原位译文', /line_translation/],
  ['暂停记忆 恢复记忆 暂停自动使用 本会话 临时 停用 resume', /set_memory_pause/],
  ['上轮记忆 上一轮记忆 记忆记录 已读记忆 手动勾选 自动召回 记忆追溯 对话历史', /turn_memories/],
  ['匹配记忆 适用记忆 本轮匹配 查询记忆 相关时使用 forquestion match', /list_memories/],
  ['数值分歧 数值不一致 指标冲突 冲突记忆 conflictingmetrics', /list_memories/],
  ['触发短语 触发词 关键词限定 指定短语 记忆匹配 triggers', /save_memory|list_memories/],
  ['记忆出处 关联出处 多份出处 多来源 交叉核对 摘录原文 原文选段 找回选段 重新定位 保留选段 reviewrange sourcequote sources 解除关联 重新核对 待核对 溯源', /save_memory|list_memories/],
  ['长期记忆 记住 忘记 偏好 模块 适用范围 memory memories scope', /memory|memories/],
  ['笔记 notes', /note|memory|memories|capture|markdown/],
  [
    '定理前提 定理假设 定理原文 前提条件 前文假设 适用范围 关联前提 笔记原文 知识主张 命题 theorem assumption premise',
    /^vell_(?:set_note_premise|export_note|list_notes|open)$/,
  ],
  ['绘图 绘画 图表 框架图 画布 plots', /visual|diagram|plot/],
  ['多光标 多鼠标 可视化 并行 绘图 回放 cursors', /_diagram$/],
  ['实时 分批 逐步 边画 live stream', /stream_(diagram|mindmap)$/],
  ['思维导图 脑图 mindmap 可视化 单光标 鼠标', /visual|mindmap/],
  ['对话 助手 进度 history', /history|messages|resume_task|task_progress|model|template|memor|codex/],
  ['编程 会话 运行实验 代码 右栏 coding chat', /codex/],
  ['实验 experiments', /run|metric|outcome|code|git_/],
  ['Git 仓库 代码 源代码管理 版本控制 git repository', /git_/],
  ['文稿 写作 writing latex', /draft|paragraph|citation|word|slides/],
  ['书目 参考文献 引用 BibTeX 引用键 原文 PDF 文献库 追加书目 章节', /insert_tex_citation|export_draft/],
  ['写作 文稿 章节 书目 打开文件', /^vell_open$/],
  ['文献 文献库 阅读 PDF 引用位置 原文 反查引用', /^vell_(?:open|export_draft)$/],
  ['记忆出处 笔记原文 定位摘录', /^vell_(?:open|list_memories)$/],
  ['投稿 submission', /submission|venue|review/],
  ['计划 plan', /plan|evidence/],
  [
    '项目检索 智能检索 自动检索 auto RAG grep 实验编号 编号匹配 关键词排序 多词检索 自然语言 BM25 keywords 混合检索 语义检索 跨语言 本机向量 hybrid',
    /^vell_search$/,
  ],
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
