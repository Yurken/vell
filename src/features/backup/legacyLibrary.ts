import type { Project, Paper } from '../../shared/model'
import type { Topic } from '../library/topics'
import { createPaper } from '../workspace/shared'
import { date, key, tags, type Legacy, type Row } from './legacyShared'

// Resolve the functional graph iteratively. Break only edges inside a cycle;
// descendants still have an unambiguous parent. Never infer a path from a name.
function topicTree(rows: Row[], issues: string[]) {
  const topics = new Map<string, Topic>()
  const parents = new Map<string, string>()
  let missing = 0,
    cycles = 0,
    unnamed = 0,
    deep = 0
  for (const row of rows) {
    const title = row.topic?.trim()
    if (!title) unnamed++
    topics.set(row.id, { id: key('topic', row), name: title || '未命名主题', entryIds: [] })
    if (row.parent_id) parents.set(row.id, row.parent_id)
  }
  const depth = new Map<string, number>()
  for (const id of topics.keys()) {
    const chain = new Set<string>()
    let cursor: string | undefined = id
    while (cursor && topics.has(cursor) && !depth.has(cursor)) {
      if (chain.has(cursor)) {
        let inCycle = false
        for (const item of chain) {
          if (item === cursor) inCycle = true
          if (inCycle) {
            parents.delete(item)
            cycles++
          }
        }
        break
      }
      chain.add(cursor)
      cursor = parents.get(cursor)
    }
    for (const item of Array.from(chain).reverse()) {
      const parent = parents.get(item)
      depth.set(item, 0)
      if (!parent) continue
      if (!topics.has(parent)) {
        missing++
        continue
      }
      // Topic views materialize the ancestor list for every row. Bound pathological chains.
      const level = depth.get(parent)! + 1
      if (level > 128) {
        deep++
        continue
      }
      topics.get(item)!.parentId = topics.get(parent)!.id
      depth.set(item, level)
    }
  }
  if (missing) issues.push(missing + ' 个主题缺少上级，已移到顶层。')
  if (cycles) issues.push(cycles + ' 个主题存在循环归属，已移到顶层并保留各自的文献。')
  if (deep) issues.push(deep + ' 处主题层级超过 128 层，已从顶层另起。')
  if (unnamed) issues.push(unnamed + ' 个主题缺少名称，暂记为「未命名主题」。')
  return topics
}

export function importLibrary(project: Project, rows: Legacy['rows'], issues: string[]) {
  const topics = topicTree(rows.research_interests ?? [], issues)
  const entries = new Map<string, Set<string>>()
  const titles = new Map<string, string>()
  const papers = new Map<string, Paper>()
  const seen = new Map<string, Paper>()
  let missing = 0,
    duplicate = 0,
    outside = 0,
    mismatch = 0,
    unfiled = 0
  for (const row of rows.papers ?? []) {
    const title = row.title || '未命名文献'
    titles.set(row.id, title)
    const citation = {
      title,
      authors: tags(row.authors),
      venue: row.venue || '',
      year: row.year || '',
      doi: row.doi || '',
      tags: tags(row.tags),
      abstract: row.abstract || '',
    }
    let paper = seen.get(row.pdfId)
    const topic = topics.get(row.research_interest_id)
    if (!topic && row.research_interest_id) unfiled++
    const members = topic ? (entries.get(topic.id) ?? new Set<string>()) : undefined
    if (row.pdfId && !paper) {
      paper = { ...createPaper(row.pdfId, row.pdfName, Number(row.pdfSize)), ...citation, added: date(row) }
      seen.set(row.pdfId, paper)
      project.papers.push(paper)
    } else {
      if (paper) duplicate++
      else if (row.issue === 'outside') outside++
      else if (row.issue === 'mismatch') mismatch++
      else missing++
      const id = key('candidate', row)
      ;(project.candidates ??= []).push({ ...citation, id })
      members?.add(id)
    }
    // Keep the verified PDF accessible in every original topic. Its duplicate
    // bibliographic records remain independently editable, including their venues.
    if (paper) {
      members?.add(paper.id)
      papers.set(row.id, paper)
    }
    if (topic && members) entries.set(topic.id, members)
  }
  if (topics.size) {
    project.topics = Array.from(topics.values())
    for (const t of project.topics) t.entryIds = Array.from(entries.get(t.id) ?? [])
  }
  if (unfiled) issues.push(unfiled + ' 条文献记录的所属主题缺失，未建立这部分归属。')
  if (missing + outside > 0)
    issues.push(missing + outside + ' 篇仅保留书目（外部路径 ' + outside + ' 篇，其余未选、缺失或无效）。')
  if (mismatch) issues.push(mismatch + ' 份 PDF 与旧库校验值不符，仅保留书目。')
  if (duplicate) issues.push(duplicate + ' 条重复 PDF 的书目保留为候选，原文由相关主题共用。')
  if (project.papers.length) issues.push('旧库未保存最后阅读页，打开 PDF 时从首页开始。')
  return { papers, titles, topics }
}
