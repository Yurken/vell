import type { Legacy, Row } from './legacyShared'

type Group = { name: string; rows: Legacy['rows'] }

// Follow IDs, never names. A cycle, a missing ancestor and its descendants all
// remain together in the unassigned project, with the original topic rows.
function roots(topics: Row[]) {
  const parents = new Map(topics.map((r) => [r.id, r.parent_id || '']))
  const result = new Map<string, string>()
  for (const row of topics) {
    if (result.has(row.id)) continue
    const path = new Set<string>()
    let id = row.id
    let root = ''
    while (parents.has(id) && !path.has(id)) {
      if (result.has(id)) {
        root = result.get(id)!
        break
      }
      path.add(id)
      const parent = parents.get(id)
      if (!parent) {
        root = id
        break
      }
      id = parent
    }
    for (const item of path) result.set(item, root)
  }
  return result
}

export function legacyGroups(rows: Legacy['rows']) {
  const topics = rows.research_interests ?? []
  const index = roots(topics)
  const topic = (row: Row) => index.get(row.research_interest_id) ?? ''
  const groups = new Map<string, Group>()
  for (const row of topics) {
    if (index.get(row.id) === row.id)
      groups.set(row.id, { name: row.topic?.trim().slice(0, 120) || '未命名主题', rows: {} })
  }
  // Empty database rows are never materialized into an empty extra project.
  const unassigned: Group = { name: '小妍 · 未分组', rows: {} }
  const related = (table: string, field: string) => {
    const owners = new Map((rows[table] ?? []).map((row) => [row.id, topic(row)]))
    return (row: Row) => owners.get(row[field]) ?? ''
  }
  const paper = related('papers', 'paper_id')
  const wiki = new Map((rows.wiki_pages ?? []).map((row) => [row.id, row]))
  const owner = new Map<string, (row: Row) => string>([
    ['research_interests', (row) => index.get(row.id) ?? ''],
    ['papers', topic],
    ['knowledge_notes', topic],
    ['paper_corpus', paper],
    ['paper_notes', paper],
    ['writing_drafts', topic],
    ['writing_versions', related('writing_drafts', 'draft_id')],
    ['wiki_pages', topic],
    ['wiki_page_revisions', related('wiki_pages', 'page_id')],
    ['wiki_page_links', related('wiki_pages', 'from_page_id')],
  ])
  for (const [table, entries] of Object.entries(rows)) {
    const resolve = owner.get(table)
    for (const row of entries) {
      const group = groups.get(resolve?.(row) ?? '') ?? unassigned
      const list = (group.rows[table] ??= [])
      // Keep the label of an out-of-project link, never replace its target
      // with a same-named local page.
      const to = table === 'wiki_page_links' && !row.target_slug && wiki.get(row.to_page_id)
      list.push(to ? { ...row, target_slug: to.slug || to.title } : row)
    }
  }
  return { roots: groups.size, groups: [...groups.values()], unassigned }
}

export function groupedReports(report: Legacy, split: ReturnType<typeof legacyGroups>) {
  const groups = [...split.groups]
  const { unassigned } = split
  if (Object.keys(unassigned.rows).length || !groups.length) groups.push(unassigned)
  return groups.map(({ name, rows }) => {
    const counts = Object.fromEntries(Object.entries(rows).map(([table, items]) => [table, items.length]))
    if (unassigned.rows === rows && report.counts.experiment_attachments)
      counts.experiment_attachments = report.counts.experiment_attachments
    return { name, report: { ...report, rows, counts } }
  })
}
