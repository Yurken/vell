import type { Project, Run, Snapshot, Workspace } from '../../shared/model'
import { searchHistory, taskProgress } from '../assistant/historySearch'
import { completeAnswer } from '../assistant/answerPlan'
import { isIsolatedMessage } from '../assistant/questionTransfer'
import { githubRepository } from '../tools/githubRepository'
import { publicAddress } from '../web/address'
import { checklist } from '../submission/revisions'
import { links } from '../research/shared'
import { find } from '../workspace/find'
import { references } from '../writing/shared'
import { asTex } from '../writing/texWriter'
import { mainFile, readTexFile, texFileList } from '../writing/texFiles'
import { referenceIndexForTex } from '../writing/texReferences'
import { type Access, type Args, tool, string, pageFields, offset, page, project, projects } from './access'

const names = {
  papers: '文献与原文元数据',
  removed_papers: '移除的文献',
  candidates: '候选文献',
  topics: '文献主题',
  matrix: '文献对比和核对历史',
  annotations: 'PDF 批注',
  line_translations: 'PDF 原位翻译、原文位置与显示状态',
  studies: '精读、翻译、复现与架构图解记录',
  notes: '笔记与版本',
  deleted_notes: '已删除笔记',
  plans: '研究计划与任务',
  evidence: '证据关系和原文位置',
  runs: '实验与附件索引',
  drafts: '文稿与历史版本',
  paragraphs: '文稿段落与引文',
  submissions: '投稿及审稿轮次',
  reviews: '审稿意见与回复',
  venues: '期刊与会议',
  memories: '助手记忆',
  templates: '项目提示模板',
  searches: '保存的文献检索',
  feeds: '文献追踪',
  messages: '助手对话记录',
  code: '实验代码快照',
}
type Kind = keyof typeof names
export function collections(access: Access) {
  return (Object.keys(names) as Kind[]).filter(
    (k) => access.privateRecords || !['messages', 'code'].includes(k),
  )
}
export function summary(p: Project) {
  return {
    id: p.id,
    name: p.name,
    question: p.question,
    view: p.view,
    draftId: p.draftId,
    counts: {
      plans: p.plans?.length ?? 0,
      papers: p.papers.length,
      candidates: p.candidates?.length ?? 0,
      notes: p.notes.length,
      runs: p.runs.length,
      drafts: p.drafts.length,
      submissions: p.submissions.length,
    },
  }
}

// Repository is a free-form local path or URL. Share only a recognized,
// canonical repository address. Never pass the original string to search.
function sharedRun({ repository, log, codeSnapshotId, ...fields }: Run, access: Access) {
  const url = githubRepository(repository)?.url
  return {
    ...fields,
    ...(url && { repository: url }),
    ...(access.privateRecords && { log, codeSnapshotId }),
  }
}

// Older exports can contain full Run objects where only frozen results belong.
function frozen(rows: Snapshot['runs']) {
  return rows?.map(({ id, name, result, source }) => ({ id, name, result, source }))
}

function snapshot(s: Snapshot) {
  return { ...s, runs: frozen(s.runs) }
}

function rowsFor(p: Project, kind: Kind, access: Access): unknown[] {
  if (!collections(access).includes(kind)) throw Error('集合不存在或未授权')
  switch (kind) {
    case 'removed_papers':
      return p.removedPapers?.map(({ paper, removed }) => ({ ...paper, removed })) ?? []
    case 'submissions':
      return p.submissions.map((s) => ({
        ...s,
        venueUrl: s.venueUrl && publicAddress(s.venueUrl),
        snapshot: s.snapshot && snapshot(s.snapshot),
        checklist: checklist(s),
      }))
    case 'venues':
      return p.venues?.map((v) => ({ ...v, url: v.url && publicAddress(v.url) })) ?? []
    case 'runs':
      return p.runs.map((run) => sharedRun(run, access))
    case 'drafts':
      return p.drafts.map((d) => ({
        ...d,
        frozenRuns: frozen(d.frozenRuns),
        versions: d.versions.map(snapshot),
      }))
    case 'matrix':
      return p.papers.map(({ id, title, method, dataset, result, evidence, checks }) => ({
        id,
        title,
        method,
        dataset,
        result,
        evidence,
        checks,
      }))
    case 'annotations':
      return p.papers.flatMap((f) => f.annotations?.map((a) => ({ ...a, paperId: f.id })) ?? [])
    case 'line_translations':
      return p.papers.flatMap((f) => f.lineTranslations ?? [])
    case 'studies':
      return p.papers.flatMap((f) => f.studies ?? [])
    case 'evidence':
      return links(p)
    case 'deleted_notes':
      return p.deletedNotes?.map(({ note, deleted }) => ({ ...note, deleted })) ?? []
    case 'reviews':
      return p.submissions.flatMap((s) => s.comments.map((c) => ({ ...c, submissionId: s.id })))
    case 'paragraphs':
      return p.drafts.flatMap((d) => d.blocks.map((b) => ({ ...b, draftId: d.id })))
    case 'memories':
      return p.assistantMemories ?? []
    case 'templates':
      return p.promptTemplates ?? []
    case 'searches':
      return p.savedSearches ?? []
    case 'feeds':
      return p.discoveryFeeds ?? []
    case 'code':
      return p.codeSnapshots ?? []
    case 'messages':
      return p.messages
        .filter((m) => completeAnswer(m) && !isIsolatedMessage(m))
        .map(({ id, sessionId, question, answer, created }) => ({
          id,
          sessionId,
          question,
          answer,
          created,
        }))
    default:
      return p[kind] ?? []
  }
}
const scoped = { projectId: string }
const draftArgs = { ...scoped, draftId: string }
export function readTools(access: Access) {
  const collection = { type: 'string', enum: collections(access) }
  return [
    tool(
      'find_actions',
      '按关键词或模块筛选已获授权的操作，省略参数列出全部。',
      { query: { ...string, maxLength: 100 }, module: { ...string, maxLength: 100 } },
      [],
    ),
    ...(access.privateRecords
      ? [
          tool(
            'search_history',
            '按关键词搜索当前会话早期问答，不含一次性资料。',
            { ...scoped, query: { ...string, maxLength: 200 }, ...pageFields },
            ['projectId', 'query'],
          ),
          tool('task_progress', '查询当前对话的上下文用量和操作进度，不返回操作参数。', {
            ...scoped,
            ...pageFields,
          }),
        ]
      : []),
    tool('list_projects', '列出授权项目、当前视图及各模块数量', pageFields, []),
    tool('get_project', '查看项目概况、当前视图和可读集合', scoped),
    tool(
      'search',
      '按关键词检索授权项目内的文献、计划、笔记、实验、文稿和投稿。省略 projectId 检索全部授权项目。',
      { ...scoped, query: string, ...pageFields },
      ['query'],
    ),
    ...collections(access).map((k) =>
      tool('list_' + k, '分页浏览' + names[k] + '。超长记录用 vell_get_record 按索引分段读取。', {
        ...scoped,
        ...pageFields,
      }),
    ),
    tool(
      'get_record',
      '按集合和 id 或从 0 开始的 index 读取一条记录。大型记录按字符偏移 offset 返回 JSON 片段。',
      { ...scoped, collection, id: string, index: offset, offset },
      ['projectId', 'collection'],
    ),
    tool(
      'export_draft',
      '查看 LaTeX 文稿。files 列出主文件和所有附属文件，tex 配合 fileName 读取指定 .tex 或 .bib 等源码，默认主文件。bibliography 查看全部参考文献、引用键和出处，references 仅返回关联文献。',
      {
        ...draftArgs,
        format: { type: 'string', enum: ['tex', 'files', 'bibliography', 'references', 'check', 'slides'] },
        fileName: string,
        offset,
      },
    ),
    tool(
      'clean_markdown',
      '使用 Vell 的 Markdown 整理工具，不修改文稿。',
      { text: { ...string, maxLength: 64000 } },
      ['text'],
    ),
  ]
}

function segment(data: unknown, args: Args) {
  const raw = JSON.stringify(data)
  const start = Number(args.offset ?? 0)
  if (raw.length <= 64000 && !start) return { record: data }
  const text = raw.slice(start, start + 64000)
  return {
    json: text,
    offset: start,
    nextOffset: start + text.length < raw.length ? start + text.length : null,
  }
}
export function records(p: Project, kind: Kind, args: Args, access: Access) {
  const rows = rowsFor(p, kind, access)
  const result = page(rows, args)
  let size = 0
  const items: unknown[] = []
  for (const row of result.items) {
    const raw = JSON.stringify(row)
    if (size + Math.min(raw.length, 16000) > 80000) break
    const index = Number(args.offset ?? 0) + items.length
    if (raw.length > 16000) {
      const value = row as { id?: string; title?: string; name?: string; text?: string }
      items.push({
        id: value.id,
        preview: (value.title ?? value.name ?? value.text ?? raw).slice(0, 250),
        index,
        truncated: true,
      })
      size += 400
    } else {
      items.push(row)
      size += raw.length
    }
  }
  const next = Number(args.offset ?? 0) + items.length
  return { items, total: rows.length, nextOffset: next < rows.length ? next : null }
}
export async function read(data: Workspace, access: Access, name: string, args: Args) {
  if (name === 'vell_list_projects') return page(projects(data, access).map(summary), args)
  if (name === 'vell_clean_markdown')
    return { text: (await import('../tools/cleanMarkdown')).cleanMarkdown(String(args.text)) }
  if (name === 'vell_search') {
    const matches = (
      args.projectId ? [project(data, access, args.projectId)] : projects(data, access)
    ).flatMap((p) => {
      const runs = p.runs.map((r) => ({ log: '', ...sharedRun(r, access) }))
      // Plot names can be local filenames. Editable plots are not an MCP collection.
      return find({ ...p, runs, plots: undefined }, String(args.query)).map((hit) => ({
        projectId: p.id,
        ...hit,
      }))
    })
    return page(matches, args)
  }
  const p = project(data, access, args.projectId)
  if (access.privateRecords && name === 'vell_search_history') return searchHistory(p, args)
  if (access.privateRecords && name === 'vell_task_progress') return taskProgress(p, args)
  if (name === 'vell_get_project') return { ...summary(p), collections: collections(access) }
  if (name === 'vell_export_draft') {
    const draft = p.drafts.find((d) => d.id === (args.draftId ?? p.draftId))
    if (!draft) throw Error('文稿不存在')
    if (args.fileName !== undefined && args.format !== undefined && args.format !== 'tex')
      throw Error('fileName 仅适用于读取源码。')
    switch (args.format) {
      case 'files':
        return segment(texFileList(draft), args)
      case 'bibliography':
        return segment(referenceIndexForTex(p, draft, true), args)
      case 'references':
        return segment(references(p, draft), args)
      case 'check':
        return segment((await import('../tools/shared')).diagnose(p, draft), args)
      case 'slides':
        return segment((await import('../tools/outline')).outline(p, draft), args)
      default:
        if (args.fileName !== undefined && args.fileName !== mainFile(draft))
          return segment(readTexFile(draft, String(args.fileName)), args)
        return segment(asTex(p, draft, undefined, true), args)
    }
  }
  const kind = collections(access).find(
    (k) => name === 'vell_list_' + k || (name === 'vell_get_record' && args.collection === k),
  )
  if (!kind) throw Error('未授权的资料类型')
  if (name !== 'vell_get_record') return records(p, kind, args, access)
  if ((args.id === undefined) === (args.index === undefined)) throw Error('请选择 id 或 index')
  const rows = rowsFor(p, kind, access)
  const row =
    args.id === undefined
      ? rows[Number(args.index)]
      : rows.find((item) => (item as { id?: string }).id === args.id)
  if (!row) throw Error('记录不存在')
  return segment(row, args)
}
