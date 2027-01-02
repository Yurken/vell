import { citedPages, type Note, type Project, type Source, type WebExcerpt } from '../../shared/model'
import { indexNotes } from '../notes/links'
import { noteTitle } from '../notes/markdown'
import { safeName } from './shared'
import type { PackageScope } from './packageScope'

export function packageNoteTitle({ id, title, text, modified, source }: Note) {
  // Imported file names may contain a private directory or device label.
  return noteTitle({ id, title, text, modified, source })
}

const invisible = /[\p{Cs}\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/gu
const fields = { method: '方法', dataset: '数据集', result: '结果' }

export function stem(index: number, title: string) {
  return index + 1 + '-' + safeName(title).replace(invisible, '-')
}

// Only generated relative paths become links. A pasted title must not insert
// HTML, a remote image or an independent link in the index.
function label(raw: string) {
  const single = raw
    .slice(0, 120)
    .replace(invisible, '')
    .replace(/\p{Cc}|\s/gu, ' ')
    .trim()
  return (
    (single || '未命名')
      .replace(/[\\\x60*_[\]<>!|&#~:@]/gu, '\\$&')
      .replace(/\bwww\./giu, (s) => s.slice(0, -1) + '\\.') + (raw.length > 120 ? '…' : '')
  )
}
function link(text: string, path: string, page?: number) {
  const href = path.replace(/[^\p{L}\p{N}/._~-]/gu, (c) =>
    encodeURIComponent(c).replace(/[!'()*]/g, (x) => '%' + x.charCodeAt(0).toString(16)),
  )
  return '[' + text + '](./' + href + (page ? '#page=' + page : '') + ')'
}

const join = (parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')
const numbered = <T>(items: T[], render: (item: T, i: number) => string) =>
  items.map((item, i) => i + 1 + '. ' + render(item, i)).join('\n')
function web(item: WebExcerpt) {
  return join(['网页', label(item.title), item.accessed ? '访问于 ' + label(item.accessed) : undefined])
}

export function packageIndex(p: Project, scope: PackageScope, images: Map<number, string>[]) {
  const { originals, summary, optional, count } = scope
  const lines: string[] = ['# ' + label(p.name), summary + ' · 共 ' + count + ' 个文件']
  if (optional) lines.push('另附 ' + optional)
  const problems = new Set<string>()
  const warn = (where: string, what: string) => {
    problems.add(where + ' · ' + what)
  }
  const section = (name: string, body: string) => {
    if (body) lines.push('## ' + name, body)
  }
  const papers = new Map(
    p.papers.map((paper, i) => [paper.id, { n: i + 1, path: 'Papers/' + stem(i, paper.title) + '.pdf' }]),
  )
  const removed = new Set(p.removedPapers?.map(({ paper }) => paper.id))
  const notes = new Map(
    p.notes.map((note, i) => [
      note.id,
      { n: i + 1, path: 'Notes/' + stem(i, packageNoteTitle(note)) + '.md' },
    ]),
  )
  const plans = new Map(p.plans?.map((plan, i) => [plan.id, i + 1]))
  const runs = new Map(p.runs.map((run, i) => [run.id, i + 1]))

  function cite(s: Source, where: string) {
    const paper = papers.get(s.paperId)
    const page = '第 ' + s.page + ' 页'
    if (!paper) {
      const state = removed.has(s.paperId) ? '原文已移除' : '缺少原文'
      warn(where, state + ' · ' + page)
      return state + ' · ' + page
    }
    const name = '文献 ' + paper.n + '，' + page
    return originals ? link(name, paper.path, s.page) : name
  }
  function noteRef(id: string, where: string) {
    const item = notes.get(id)
    if (item) return link('笔记 ' + item.n, item.path)
    warn(where, '缺少关联笔记')
    return '缺少关联笔记'
  }
  function planRef(id: string, where: string) {
    const n = plans.get(id)
    if (n) return '计划 ' + n
    warn(where, '缺少关联计划')
    return '缺少关联计划'
  }

  lines.push(
    join([
      link('研究计划', '研究计划.md'),
      link('文献资料', '文献.json'),
      link('候选书目', '候选书目.json'),
      scope.classification ? link('文献归类', '文献归类.json') : undefined,
      link('实验记录', '实验.json'),
    ]),
  )
  if (p.papers.length && !originals) lines.push('本包未附 PDF 原件。下列文献编号与文献资料中的顺序一致。')
  section(
    '文献',
    numbered(p.papers, (paper, i) => {
      const name = label(paper.title)
      const where = '文献 ' + (i + 1)
      const evidence = (['method', 'dataset', 'result'] as const).map((field) => {
        const source = paper.evidence?.[field]
        return source && fields[field] + ' · ' + cite(source, where)
      })
      return join([
        originals ? link(name, papers.get(paper.id)!.path) : name,
        paper.authors ? label(paper.authors) : undefined,
        paper.year ? label(paper.year) : undefined,
        ...evidence,
      ])
    }),
  )

  const wiki = indexNotes(p.notes)
  section(
    '笔记',
    numbered(p.notes, (n, i) => {
      const where = '笔记 ' + (i + 1)
      const refs = new Set<string>()
      for (const title of wiki.parsed.get(n.id)?.links ?? []) {
        const matches = wiki.resolve(n, title)
        if (matches.length === 1) refs.add(noteRef(matches[0].id, where))
        else warn(where, '未确定笔记链接「' + label(title) + '」')
      }
      return join([
        link(label(packageNoteTitle(n)), notes.get(n.id)!.path),
        n.source && cite(n.source, where),
        ...(n.premises ?? []).map(({ source }, j) => '前提 ' + (j + 1) + ' · ' + cite(source, where)),
        n.web && web(n.web),
        ...refs,
      ])
    }),
  )
  section(
    '研究计划',
    numbered(p.plans ?? [], (plan, i) => {
      const latest = plan.versions[0]
      return join([
        label(plan.kind),
        plan.done ? '已完成' : undefined,
        label(latest.text),
        ...latest.sources.map(({ kind, source }) => label(kind) + ' ' + cite(source, '计划 ' + (i + 1))),
      ])
    }),
  )
  section(
    '实验',
    numbered(p.runs, (run, i) => {
      const where = '实验 ' + (i + 1)
      return join([
        label(run.name),
        run.status && label(run.status),
        run.planId && planRef(run.planId, where),
        run.source && cite(run.source, where),
      ])
    }),
  )

  if (p.drafts.length) lines.push('## 文稿')
  for (const [i, d] of p.drafts.entries()) {
    const prefix = 'Drafts/' + stem(i, d.title)
    const frozen = new Map(d.frozenRuns?.map((r) => [r.id, r]))
    lines.push(
      '### ' +
        (i + 1) +
        '. ' +
        link(label(d.title), d.texProject ? prefix + '/' + d.texProject.main : prefix + '.tex'),
      join([link('书目', prefix + '.bib'), link('逐段出处', prefix + '-出处.json')]),
    )
    const blocks: string[] = []
    for (const [j, b] of d.blocks.entries()) {
      const where = '文稿 ' + (i + 1) + ' · 第 ' + (j + 1) + ' 段'
      const list: string[] = []
      if (b.web) list.push(web(b.web))
      for (const s of citedPages(b)) list.push(cite(s, where))
      if (b.noteId) list.push(noteRef(b.noteId, where))
      for (const id of new Set([...(b.runId ? [b.runId] : []), ...(b.runIds ?? [])])) {
        const n = runs.get(id)
        const prior = frozen.get(id)
        if (!n) warn(where, '缺少关联实验')
        const entry = n ? '实验 ' + n : '缺少关联实验'
        if (prior && (!n || prior.result !== p.runs[n - 1].result || prior.name !== p.runs[n - 1].name)) {
          list.push(entry + '（稿件快照 · ' + label(prior.name) + '）')
        } else list.push(entry)
      }
      if (b.matrixCell) {
        const paper = papers.get(b.matrixCell.paperId)
        if (!paper) warn(where, '缺少对照表文献')
        else list.push('对照表 · 文献 ' + paper.n + ' · ' + fields[b.matrixCell.field])
      }
      const image = images[i]?.get(j)
      if (image) list.push(link('插图', (d.texProject ? prefix + '/' : 'Drafts/') + image))
      if (list.length) blocks.push('- 第 ' + (j + 1) + ' 段 · ' + join(list))
      else if (!b.section && /\d/u.test(b.text)) warn(where, '含数字，未关联出处')
    }
    if (blocks.length) lines.push(blocks.join('\n'))
  }
  section('待核对', [...problems].map((text) => '- ' + text).join('\n'))
  section(
    '文件核对',
    '在 Vell 对话中打开「技能 → 核对资料包」并选择原始 ZIP，或在解压目录中按 ' +
      link('SHA256SUMS', 'SHA256SUMS') +
      ' 核对文件。清单不含自身，不能证明资料来源。',
  )
  return lines.join('\n\n') + '\n'
}
