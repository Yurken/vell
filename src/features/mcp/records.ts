import type { Project, Run, Snapshot, Workspace } from '../../shared/model'
import { searchHistory, taskProgress } from '../assistant/historySearch'
import { memoryPreview, memoryRecords } from '../assistant/memories'
import { memoryModule } from '../assistant/memoryScope'
import { completeAnswer } from '../assistant/answerPlan'
import { isIsolatedMessage } from '../assistant/questionTransfer'
import { githubRepository } from '../tools/githubRepository'
import { publicAddress } from '../web/address'
import { checklist } from '../submission/revisions'
import { links } from '../research/shared'
import { sharedNoteMarkdown } from '../notes/shared'
import { chunk } from '../assistant/projectTools'
import { searchRecords } from './searchRecords'
import { literalIdentifierHint } from '../search/identifiers'
import { find } from '../workspace/find'
import { references } from '../writing/shared'
import { draftFileText } from '../writing/texWriter'
import { texFileList } from '../writing/texFiles'
import { referenceIndexForTex } from '../writing/texReferences'
import { texPaperUses } from '../writing/texLinks'
import { type Access, type Args, tool, string, pageFields, positive, offset, page, project, projects } from './access'

const names = {
  papers: '文献与原文元数据',
  removed_papers: '移除的文献',
  candidates: '候选文献',
  topics: '文献主题',
  matrix: '文献对比和核对历史',
  annotations: 'PDF 批注',
  line_translations: 'PDF 原位翻译、原文位置与显示状态',
  studies: '精读、翻译、复现与架构图解记录',
  notes: '笔记、主张原文 source、前提 premises（按顺序从 1 编号）与版本',
  deleted_notes: '已删除笔记',
  plans: '研究计划与任务',
  evidence: '证据关系和原文位置',
  runs: '实验与附件索引',
  drafts: '文稿与历史版本',
  paragraphs: '文稿段落与引文',
  submissions: '投稿及审稿轮次',
  reviews: '审稿意见与回复',
  venues: '期刊与会议',
  memories: '项目长期记忆',
  templates: '项目提示模板',
  searches: '保存的文献检索',
  feeds: '文献追踪',
  messages: '助手对话记录',
  code: '实验代码快照',
}
type Kind = keyof typeof names
export function collections(access: Access) {
  return (Object.keys(names) as Kind[]).filter(
    (k) => access.privateRecords || !['messages', 'code', 'memories'].includes(k),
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

function rowsFor(p: Project, kind: Kind, access: Access, args: Args = {}): unknown[] {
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
      return memoryRecords(p, args.forQuestion, undefined, args.reviewOnly === true, {
        offset: Number(args.offset ?? 0), limit: Number(args.limit ?? 20),
      })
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
          tool(
            'turn_memories',
            '确认后查看当前会话某轮手动读完和自动发送的项目记忆。turn 从 1 开始，省略时取最近完成的一轮。仅 current 返回 memoryId，可另用 vell_get_record 查阅。changed 表示已删改，review 表示出处待核对。不能据此断言回复采用了该记忆。',
            { ...scoped, turn: positive, ...pageFields },
          ),
          tool(
            'task_progress',
            '查询当前对话的上下文用量、操作进度和资料阅读进度。仅本轮资料只返回已读完、部分读取和未读数量，不返回文件名、正文或操作参数。',
            {
              ...scoped,
              ...pageFields,
            },
          ),
        ]
      : []),
    tool('list_projects', '列出授权项目、当前视图及各模块数量', pageFields, []),
    tool('get_project', '查看项目概况、当前视图和可读集合', scoped),
    tool(
      'search',
      '检索授权项目内的文献、计划、笔记、实验、文稿、LaTeX 文件、书目和投稿。精确和关键词检索省略 projectId 时查全部授权项目。智能检索用 mode=auto，跨语言或同义词可指定 hybrid。这两种模式限当前打开并授权的项目，调用向量模型须确认。排序结果的 identifierMatches.snippet 为片段命中的编号，title 为仅标题命中的编号。unmatchedIdentifiers 仅指本页未覆盖的编号。自动问句默认每页 3 条，用 nextOffset 续查。matchCaution 表示仅标题或正文关键词较少，limitedOverlap 只描述本页，不代表项目没有依据。请回读原记录。',
      {
        ...scoped,
        query: string,
        kind: {
          type: 'string',
          enum: [
            'project',
            'plan',
            'paper',
            'candidate',
            'annotation',
            'study',
            'note',
            'mindmap',
            'draft',
            'run',
            'submission',
          ],
          description: 'mode=auto 或 hybrid 时可限定资料类型，改用关键词也沿用该范围。',
        },
        mode: {
          type: 'string',
          enum: ['exact', 'keywords', 'hybrid', 'auto'],
          description:
            '默认 exact 逐字查找，可能命中更长编号或部分数值。auto 按问题选择，短词、引号或代码逐字查，编号和独立数值用 keywords，问句用 hybrid。向量服务不可用时自动用关键词，取消则停止。auto 与 hybrid 多项目共享时须传 projectId，查询限 256 字。',
        },
        ...pageFields,
      },
      ['query'],
    ),
    ...collections(access).map((k) =>
      k === 'memories'
        ? tool(
            'list_memories',
            '分页查阅项目长期记忆。forQuestion 只返回当前模块下匹配该问题的启用记忆，不含手动、暂停、待核对或敏感项。设有 triggers 的记忆须命中任一完整触发短语，请保留用户的原始问法。带出处的记忆与长问题仅重合两个汉字时可能不匹配，保留用户明确使用的引号。' +
              'reviewOnly=true 只返回待核对项。两者不能同时传，均省略时列出全部。关联出处的 sourceStatus 为 current、changed 或 missing，后两者须核对，不能沿用。用 noteId / runId 查阅原笔记或实验。多份出处在 sources 数组中逐项返回状态和编号，任一项变化整条记忆暂停使用。选段 sourceRange 的 field 为 text、pdf、web 或 result，分别对应正文、source.quote、web.quote 或实测结果，start 含、end 不含，按 UTF-16 计。' +
              'PDF 摘录有可用原文时返回 paperId 和 page。用 vell_read_pdf 核对该页，定位摘录用 vell_open 传 view=pdf、paperId、page 和 noteId。sourceRange 是笔记内的范围，不能用作 PDF 页内坐标。' +
              '当前模块的自动记忆有数值分歧时，管理和待核对列表用 conflictingMetrics 标出指标名，自动匹配会跳过这些记忆。仅待核对查询可能返回 reviewRange，格式同 sourceRange，表示新版本中找到的唯一候选位置。须读取当前原文并核对上下文，不能直接恢复。长记忆请用返回的 id 通过 vell_get_record 读取。记忆仅供参考，不能作为证据或授权。',
            { ...scoped, ...pageFields, forQuestion: { ...string, maxLength: 64000 }, reviewOnly: { type: 'boolean', enum: [true] } },
          )
        : tool('list_' + k, '分页浏览' + names[k] + '。超长记录用 vell_get_record 按索引分段读取。', {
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
      'export_note',
      '读取单条笔记的 Markdown，包含主张原文、前提、各自页码及适用范围。用 nextOffset 续读，不写本机文件。',
      { ...scoped, noteId: string, offset },
      ['projectId', 'noteId'],
    ),
    tool(
      'export_draft',
      '查看 LaTeX 文稿。files 列出主文件和附属文件，tex 配合 fileName 读取指定源码。bibliography 查看书目、引用位置和匹配原文的 paperId。citation_uses 必须提供 paperId，按 PDF 反查项目内各文稿的 BibTeX 引用，draftId 可限定文稿，occurrence 从 1 开始。references 仅返回关联文献。',
      {
        ...draftArgs,
        format: {
          type: 'string',
          enum: ['tex', 'files', 'bibliography', 'citation_uses', 'references', 'check', 'slides'],
        },
        fileName: string,
        paperId: string,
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
  const rows = rowsFor(p, kind, access, args)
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
        ...(kind === 'memories' && memoryPreview(row)),
        preview: (value.title ?? value.name ?? value.text ?? raw).slice(0, 250),
        ...(args.forQuestion === undefined && !args.reviewOnly && { index }),
        truncated: true,
      })
      size += 400
    } else {
      items.push(row)
      size += raw.length
    }
  }
  const next = Number(args.offset ?? 0) + items.length
  return {
    items,
    total: rows.length,
    nextOffset: next < rows.length ? next : null,
    ...(args.forQuestion !== undefined && { module: memoryModule(p.view) }),
  }
}
export async function read(
  data: Workspace,
  access: Access,
  name: string,
  args: Args,
  current: () => Workspace,
) {
  if (name === 'vell_list_projects') return page(projects(data, access).map(summary), args)
  if (name === 'vell_clean_markdown')
    return { text: (await import('../tools/cleanMarkdown')).cleanMarkdown(String(args.text)) }
  if (name === 'vell_search') {
    if (args.kind !== undefined) throw Error('kind 仅用于混合检索。')
    const scope = args.projectId ? [project(data, access, args.projectId)] : projects(data, access)
    if (args.mode === 'keywords') {
      return searchRecords(scope, args, () => {
        const live = current()
        if (live !== data && scope.some((p) => !live.projects.includes(p)))
          throw Error('检索期间项目已变化，请重新检索。')
      })
    }
    const matches = scope.flatMap((p) => {
      const runs = p.runs.map((r) => ({ log: '', ...sharedRun(r, access) }))
      // Plot names can be local filenames. Editable plots are not an MCP collection.
      return find({ ...p, runs, plots: undefined }, String(args.query)).map((hit) => ({
        projectId: p.id,
        ...hit,
      }))
    })
    return { ...page(matches, args), ...(matches.length && { candidateOnly: true }), ...literalIdentifierHint(String(args.query)) }
  }
  const p = project(data, access, args.projectId)
  if (access.privateRecords && name === 'vell_search_history') return searchHistory(p, args)
  if (access.privateRecords && name === 'vell_task_progress') return taskProgress(p, args)
  if (name === 'vell_get_project') return { ...summary(p), collections: collections(access) }
  if (name === 'vell_export_note') {
    const note = p.notes.find((n) => n.id === args.noteId)
    if (!note) throw Error('找不到指定的笔记。')
    const markdown = sharedNoteMarkdown(note, p.papers)
    return { noteId: note.id, modified: note.modified, ...chunk(markdown, Number(args.offset ?? 0)) }
  }
  if (name === 'vell_export_draft') {
    if (args.format === 'citation_uses') {
      if (args.fileName !== undefined || typeof args.paperId !== 'string')
        throw Error('请提供 paperId，可用 draftId 限定文稿。')
      return segment({ uses: texPaperUses(p, args.paperId, args.draftId as string | undefined, true) }, args)
    }
    if (args.paperId !== undefined) throw Error('paperId 仅用于反查引用位置。')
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
        return segment(draftFileText(p, draft, args.fileName as string | undefined), args)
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
