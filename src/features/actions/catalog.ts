import { filterActions } from './discovery'
import { type Tool, type Args, tool, object, validate } from '../mcp/access'
import { writeTools } from '../mcp/domain'
import { readTools } from '../mcp/records'
import { openView } from '../mcp/navigation'
import { prepareStudy, readPages } from '../mcp/papers'
import { actionSkills } from '../tools/catalog'
import { desktopTools } from './desktop'
import type { TaskAliases } from './aliases'

const labels: Record<string, string> = {
  create_project: '新建项目',
  update_project: '修改项目',
  save_plan: '保存研究计划',
  link_plan_evidence: '关联计划证据',
  capture_web: '保存网页摘录',
  save_note: '保存笔记',
  set_note_premise: '管理笔记前提',
  export_note: '导出笔记 Markdown',
  snapshot_note: '保存笔记版本',
  trash_note: '将笔记移至回收站',
  restore_note: '恢复笔记',
  save_search: '保存检索词',
  save_template: '保存提示模板',
  save_memory: '保存项目记忆',
  delete_memory: '删除项目记忆',
  set_memory_pause: '调整本会话记忆',
  save_reference: '保存书目',
  screen_paper: '筛选文献',
  save_topic: '保存文献主题',
  file_paper: '整理文献归属',
  trash_paper: '移除文献',
  restore_paper: '恢复文献',
  update_matrix: '修改文献对比',
  save_annotation: '保存原文标注',
  save_line_translation: '保存 PDF 原位翻译',
  set_line_translation: '管理 PDF 原位译文',
  prepare_study: '确定研读范围',
  add_study: '保存研读记录',
  save_run: '保存实验记录',
  record_outcome: '记录实验结果',
  save_draft: '保存文稿',
  save_draft_file: '修改 LaTeX 附属文件',
  export_draft: '导出 LaTeX 文稿',
  save_paragraph: '保存段落',
  add_citation: '添加引用',
  insert_tex_citation: '插入 LaTeX 引用',
  snapshot_draft: '保存文稿版本',
  restore_draft: '恢复文稿版本',
  save_venue: '保存刊会',
  save_submission: '保存投稿记录',
  set_submission_check: '修改投稿清单',
  freeze_submission: '保存送审副本',
  advance_submission: '开始新一轮返修',
  save_review: '保存审稿意见或回复',
  create_diagram: '新建示意图',
  draw_diagram: '绘制科研示意图',
  trace_diagram: '描摹轮廓',
  create_mindmap: '新建思维导图',
  edit_diagram: '修改示意图',
  edit_mindmap: '修改思维导图',
  save_plot: '保存数据图',
  open: '打开项目记录',
  import_pdf: '导入 PDF',
  read_pdf: '查阅文献原文',
  get_record: '查阅项目记录',
  task_progress: '查询任务进度',
  turn_memories: '查看本轮记忆记录',
  find_actions: '筛选可用操作',
  search_history: '检索当前对话',
  list_messages: '查阅当前对话',
  list_memories: '查阅项目记忆',
  list_deleted_notes: '查阅已删除笔记',
  list_removed_papers: '查阅已移除文献',
  list_templates: '查阅提示模板',
  ...Object.fromEntries(desktopTools.map((d) => [d.name.slice(5), d.title])),
}
const fields: Record<string, string> = {
  open: '发现新版时打开更新页面',
  format: '格式',
  tex: 'LaTeX 源稿',
  turn: '对话轮次',
  url: '网址',
  quote: '摘录原文',
  sourceQuote: '记忆出处原文',
  authors: '作者',
  year: '年份',
  text: '正文',
  noteId: '笔记',
  planId: '研究计划',
  name: '名称',
  title: '标题',
  changes: '修改内容',
  paperId: '文献',
  translationId: '原位译文',
  action: '操作',
  source: '原文出处',
  plotId: '绘图',
  mindMapId: '思维导图',
  kind: '类型',
  parentId: '上级',
  draftId: '文稿',
  versionId: '版本',
  blockId: '段落',
  expectedText: '原内容',
  expectedUpdated: '记忆版本',
  expectedModified: '笔记版本',
  premiseNumber: '前提序号',
  expectedTex: '原 LaTeX 源码',
  fileName: '文件名',
  citationKey: '引用键',
  occurrence: '文件内第几处',
  afterText: '插入位置前的原文',
  remove: '移除',
  question: '研究问题',
  forQuestion: '匹配问题',
  reviewOnly: '只查待核对项',
  date: '日期',
  done: '已完成',
  query: '检索词',
  service: '服务',
  sections: '幻灯片',
  collection: '资料范围',
  runId: '实验',
  submissionId: '投稿',
  label: '标签',
  table: '数据表',
  skill: '技能',
  id: '记录',
  originals: '包含 PDF 原文',
  reviews: '包含标注和筛选记录',
  details: '包含实验详情',
  status: '状态',
  reply: '回复',
  note: '备注',
  drawing: '绘图指令',
  nodes: '节点',
  edges: '连线',
  topicId: '主题',
  venue: '刊会',
  language: '目标语言',
  task: '任务',
  result: '结果',
  config: '参数',
  log: '日志',
  view: '模块',
  page: '页码',
  field: '字段',
  confirm: '覆盖关联内容',
  memo: '备忘',
  start: '起始页',
  count: '页数',
}

const allReads = readTools({ privateRecords: true, write: false })
export const actions = [
  ...allReads,
  readPages,
  prepareStudy,
  ...writeTools,
  openView,
  tool('import_pdf', '选择本机 PDF 并加入当前项目，不接收路径或文件字节。', {}, []),
  ...desktopTools,
].map((spec) => {
  // Single-project assistant grants never accept an identifier for the workspace.
  const props = { ...(spec.inputSchema.properties as Args) }
  delete props.projectId
  if (spec.name === 'vell_search') {
    props.query = { type: 'string', minLength: 1, maxLength: 256 }
    props.limit = { type: 'integer', minimum: 1, maximum: 12 }
  }
  if (spec.name === 'vell_stream_mindmap') delete props.stream
  const required = (spec.inputSchema.required as string[]).filter((k) => k !== 'projectId')
  return {
    name: spec.name,
    description:
      spec.name === 'vell_search'
        ? '检索本轮授权的当前项目，包括 LaTeX 文件和书目。默认 auto 智能检索，短词、引号内原句和代码用 exact 逐字查，实验编号或单独的完整数值用 keywords。自然语言用 hybrid，经用户确认后调用本机向量模型，不可用时按关键词排序，取消则停止。自动问句默认每页 3 条，用 nextOffset 续查。matchCaution 标注仅标题或正文关键词较少的候选，limitedOverlap 只描述本页。identifierMatches 区分片段和标题命中，unmatchedIdentifiers 仅指本页未匹配的编号。用 read_project 按 id 和 offset 核对。'
        : spec.name === 'vell_read_pdf'
          ? '按页读取 PDF，长页用 read_paper 续读。'
          : spec.name === 'vell_list_memories'
            ? spec.description + '选段有 readOffset 时，用 read_project 传 id=noteId 或 runId、offset=readOffset 回读原文和上下文。sourceRange.start 和 reviewRange.start 属于原字段，不能当作 offset。'
            : spec.description,
    inputSchema: { ...spec.inputSchema, properties: props, required },
  }
})
export function titleOf(spec: Tool) {
  return labels[spec.name.slice(5)] ?? spec.description.split('。')[0]
}

export function listActions(input: Args) {
  if (!object(input) || Object.keys(input).some((k) => !['name', 'query', 'module'].includes(k)))
    throw Error('请按操作名、模块或关键词查询。')
  if (input.name !== undefined) {
    const item = actions.find((t) => t.name === input.name)
    if (!item) throw Error('操作不存在，请先查询操作列表。')
    return item
  }
  return {
    scope:
      '仅当前项目。id 使用 list_project 或本轮返回的编号。星号为必需参数，用 list_actions({name}) 获取字段及枚举。结果中 interactive 代表尚需用户操作。',
    actions: filterActions(actions, input, titleOf).map((t) => [
      t.name,
      titleOf(t),
      Object.keys(t.inputSchema.properties)
        .map((k) => k + (t.inputSchema.required.includes(k) ? '*' : ''))
        .join(' '),
    ]),
    skills: actionSkills.map((t) => [t.id, t.name]),
  }
}

export function parseAction(input: Args) {
  if (
    !object(input) ||
    Object.keys(input).length !== 2 ||
    !object(input.args) ||
    typeof input.name !== 'string'
  )
    throw Error('请提供操作名 name 和参数对象 args。')
  const spec = actions.find((t) => t.name === input.name)
  if (!spec) throw Error('操作不存在或未授权。')
  validate(spec.inputSchema, input.args)
  return { spec, args: input.args }
}

export function displayFields(args: Args, ids?: TaskAliases): [string, string][] {
  return Object.entries(args)
    .filter(([k]) => k !== 'projectId')
    .map(([key, value]) => {
      const text =
        typeof value === 'string'
          ? value
          : typeof value === 'boolean'
            ? value
              ? '是'
              : '否'
            : JSON.stringify(value, null, 2)
      const shown =
        key === 'skill'
          ? actionSkills.find((s) => s.id === text)?.name
          : key === 'id' || key.endsWith('Id')
            ? ids?.describe(text)
            : text
      return [fields[key] ?? key, shown ?? text]
    })
}
