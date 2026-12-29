import {
  paperAt,
  type Block,
  type Paper,
  type Project,
  type Source,
  type WebExcerpt,
} from '../../shared/model'
import { duplicateRunNames } from '../experiments/runNames'
import { validPath } from '../experiments/snapshotData'
import type { Candidate } from '../library/types'
import { noteTitle } from '../notes/markdown'
import { githubRepository } from '../tools/githubRepository'
import { publicAddress } from '../web/address'

export const kinds = {
  project: '项目',
  plan: '研究计划',
  paper: '文献',
  candidate: '候选文献',
  annotation: '标注',
  study: '研读',
  note: '笔记',
  mindmap: '思维导图',
  plot: '绘图',
  draft: '文稿',
  run: '实验',
  code: '代码快照',
  venue: '期刊与会议',
  submission: '投稿',
}

type Kind = keyof typeof kinds
type Entry = {
  id: string
  kind: Kind
  title: string
  body: () => string
  source?: Source
}

// Screen before matching or slicing, including old snapshots restored from a backup.
const credential =
  /(?:password|passwd|passphrase|pwd|secret|token|api[_. -]?key|access[_. -]?key(?:_id)?|private[_. -]?key|authorization|cookie|connectionstring|密钥|密码|口令)["']?\s*[:=]|\b(?:bearer|basic)\s+[a-z0-9+/_-]{8,}|:\/\/[^\s/@]+:[^\s/@]+@|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|hf_|AIza)[a-z0-9_-]{12,}|eyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}/i

export function screened(value: string) {
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i.test(value)) return '[已略去疑似密钥]'
  if (!credential.test(value)) return value
  return value
    .split(/\r\n?|\n/)
    .map((s) => (credential.test(s) ? '[已略去疑似凭据]' : s))
    .join('\n')
}

function fields(values: Record<string, string | number | undefined>) {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([label, value]) => label + ' · ' + value)
    .join('\n')
}

function reference(f: Paper | Candidate) {
  return fields({
    作者: f.authors,
    年份: f.year,
    刊会: f.venue,
    DOI: f.doi,
    引文键: f.bibKey,
    标签: f.tags,
    筛选: f.screening?.status,
    理由: f.screening?.reason,
    摘要: f.abstract,
  })
}

function webText(web?: WebExcerpt) {
  return web && fields({ 网页: web.title, 网址: publicAddress(web.url), 摘录: web.quote })
}

// Only project research fields are projected. Do not serialize stored objects here:
// local paths, raw media, deleted records, editor state and chats must stay local.
export type RecordAlias = (kind: Kind, index: number) => string
export function projectRecords(p: Project, alias: RecordAlias = (kind, index) => kind + ':' + (index + 1)) {
  const entries: Entry[] = []
  const counts: Partial<Record<Kind, number>> = {}
  function add(kind: Kind, title: string, body: Entry['body'], source?: Source) {
    const n = (counts[kind] ?? 0) + 1
    counts[kind] = n
    const id = alias(kind, n - 1)
    entries.push({ id, kind, title: screened(title), body: () => screened(body()), source })
    return id
  }
  const paperIds = new Map(p.papers.map((f, i) => [f.id, alias('paper', i)]))
  function citation(source?: Source) {
    if (!source) return
    const id = paperIds.get(source.paperId)
    return id && [id, '第 ' + source.page + ' 页', source.quote].filter(Boolean).join(' · ')
  }
  function paragraphs(blocks: Block[]) {
    return blocks
      .map((b, i) =>
        [
          '§' + (i + 1) + ' ' + b.text,
          webText(b.web),
          citation(b.source),
          ...(b.extraSources ?? []).map(citation),
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n')
  }

  const pdf = paperAt(p)
  const place: { module: string; id?: string; page?: number } = {
    module: p.view.startsWith('pdf:') ? 'pdf' : p.view,
  }
  if (pdf) {
    place.id = paperIds.get(pdf.id)
    place.page = pdf.page
  }
  add('project', p.name, () =>
    fields({
      研究问题: p.question,
      文献主题: p.topics?.map((t) => t.name).join('、'),
      跟踪检索词: p.savedSearches?.map((s) => s.query).join('、'),
    }),
  )
  for (const plan of p.plans ?? []) {
    const version = plan.versions[0]
    const id = add('plan', plan.kind + ' · ' + version.text.split('\n', 1)[0].slice(0, 80), () =>
      [
        plan.done ? '已完成' : '待办',
        plan.date,
        version.text,
        ...version.sources.map((s) => [s.kind, citation(s.source)].filter(Boolean).join(' · ')),
      ]
        .filter(Boolean)
        .join('\n'),
    )
    if (p.view === 'home' && plan.id === p.planId) place.id = id
  }
  for (const f of p.papers) {
    const id = add('paper', f.title, () =>
      [
        reference(f),
        fields({
          主题: p.topics
            ?.filter((t) => t.entryIds.includes(f.id))
            .map((t) => t.name)
            .join('、'),
          方法: f.method,
          方法证据: citation(f.evidence?.method),
          数据集: f.dataset,
          数据集证据: citation(f.evidence?.dataset),
          结果: f.result,
          结果证据: citation(f.evidence?.result),
        }),
      ]
        .filter(Boolean)
        .join('\n'),
    )
    for (const a of f.annotations ?? []) {
      if (a.source.paperId !== f.id) continue
      add(
        'annotation',
        id + ' · 第 ' + a.source.page + ' 页 · ' + f.title,
        () => fields({ 标注原文: citation(a.source), 备注: a.note }),
        a.source,
      )
    }
    for (const s of f.studies ?? [])
      add('study', id + ' · ' + s.task + ' · ' + f.title, () =>
        fields({ 起始页: s.start, 页数: s.count, 研读记录: s.text }),
      )
  }
  for (const c of p.candidates ?? []) add('candidate', c.title, () => reference(c))
  for (const n of p.notes) {
    const id = add(
      'note',
      noteTitle(n),
      () => [n.text, webText(n.web), citation(n.source)].filter(Boolean).join('\n'),
      n.source,
    )
    if (p.view === 'notes' && p.noteId === n.id) place.id = id
  }
  for (const map of p.mindMaps ?? []) {
    const id = add('mindmap', map.nodes[0]?.topic || '思维导图', () => {
      const numbers = new Map(map.nodes.map((n, i) => [n.id, i + 1]))
      return map.nodes
        .map((node, i) => {
          const c = node.content
          return fields({
            节点: i + 1,
            父节点: node.parentId && numbers.get(node.parentId),
            主题: node.topic,
            标签: c?.tags?.join('、'),
            笔记: c?.note,
            公式: c?.equation,
            来源: citation(node.source),
            任务: c?.task && (c.task.done ? '已完成' : '待办'),
            日期: c?.task?.date,
            网址: c?.url && publicAddress(c.url),
            附件: c?.attachment?.name,
            附件文字: c?.attachment?.text,
          })
        })
        .join('\n\n')
    })
    if (p.view === 'mindmap' && p.mindMapId === map.id) place.id = id
  }
  for (const plot of p.plots ?? []) {
    const id = add('plot', plot.name, () => {
      if (plot.kind === 'diagram') {
        const labels = new Map(plot.nodes.map((node) => [node.id, node.label]))
        return [
          ...labels.values(),
          ...plot.edges.map((e) =>
            [labels.get(e.from), e.label, labels.get(e.to)].filter(Boolean).join(' → '),
          ),
        ].join('\n')
      }
      return fields({
        图形: plot.kind,
        标题: plot.title,
        横轴: plot.xLabel || plot.x,
        纵轴: plot.yLabel || plot.ys.join('、'),
        误差列: plot.error,
        数据: plot.text,
      })
    })
    if (p.view === 'plots' && p.plotId === plot.id) place.id = id
  }
  for (const d of p.drafts) {
    const id = add('draft', d.title, () => [paragraphs(d.blocks), d.memo].filter(Boolean).join('\n'))
    if (p.view === 'write' && p.draftId === d.id) place.id = id
  }
  const names = duplicateRunNames(p.runs)
  for (const r of p.runs)
    add(
      'run',
      names.get(r.id) ?? r.name,
      () =>
        fields({
          状态: r.status ?? '已记录',
          分组: r.group,
          随机种子: r.seed,
          样本数: r.sampleCount,
          单位: r.unit,
          参数: r.config,
          预期: r.expected,
          论文报告值: r.reported,
          结果: r.result,
          解释: r.interpretation,
          失败原因: r.failure,
          运行环境: r.environment,
          数据版本: r.dataVersion,
          代码版本: r.revision,
          仓库: githubRepository(r.repository)?.url,
          证据: citation(r.source),
          代码快照: p.codeSnapshots?.find((s) => s.id === r.codeSnapshotId)?.name,
          附件: r.attachments?.map((a) => a.name).join('、'),
          日志: r.log,
        }),
      r.source,
    )
  for (const snapshot of p.codeSnapshots ?? [])
    for (const file of snapshot.files)
      if (validPath(file.path)) add('code', snapshot.name + ' · ' + file.path, () => file.text)
  for (const v of p.venues ?? [])
    add('venue', v.name, () =>
      fields({
        类型: v.kind,
        网址: v.url && publicAddress(v.url),
        截止日期: v.deadline,
        备注: v.note,
      }),
    )
  for (const s of p.submissions) {
    const id = add('submission', s.venue, () =>
      [
        fields({
          状态: s.status,
          截止日期: s.deadline,
          轮次: s.round,
          文稿: p.drafts.find((d) => d.id === s.draftId)?.title,
          摘要: s.materials?.abstract,
          投稿信: s.materials?.letter,
          预审意见: s.materials?.review,
        }),
        ...(s.checklist ?? []).map((c) => (c.done ? '[x] ' : '[ ] ') + c.label),
        ...s.comments.map((c) =>
          fields({ 审稿意见: c.text, 回复: c.reply, 状态: c.resolved ? '已解决' : '待处理' }),
        ),
        s.snapshot && '投稿版本\n' + paragraphs(s.snapshot.blocks),
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    if (p.view === 'submission' && p.review?.submissionId === s.id) place.id = id
  }
  return { entries, counts, place }
}
