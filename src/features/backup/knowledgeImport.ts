import type { Note, NoteVersion, Project } from '../../shared/model'
import { anchorAll, noteLinks } from '../notes/links'
import { frontMatter } from '../notes/markdown'
import { date, joined, key, type Legacy, type Row } from './legacyShared'
import { slug, wikiLinks, type Page } from './knowledgeImportLinks'
import { importSurveys } from './knowledgeImportSurveys'

function text(row: Row, topic: string) {
  const raw = row.content || ''
  const title = (row.title?.trim() || row.slug?.trim() || '未命名 Wiki 页').replace(/[\r\n]+/g, ' ')
  const meta = frontMatter(raw)
  const first = /^#\s+([^\n\r]+)/.exec(meta.body.trimStart())?.[1]?.trim()
  const heading = title === meta.title || title === first ? '' : '# ' + title
  const tag = topic ? '#Wiki #' + topic : '#Wiki'
  // Keep existing Markdown, aliases, code fences and front matter verbatim.
  const prefix = raw.slice(0, raw.length - meta.body.length)
  const extra = joined(tag, row.summary && row.summary !== raw ? row.summary : '')
  return prefix + (heading ? joined(heading, extra, meta.body) : joined(meta.body, extra))
}

function version(row: Row, topic: string): NoteVersion {
  const number = row.revision_number ? ' ' + row.revision_number : ''
  return {
    id: key('wiki-version', row),
    text: text(row, topic),
    label: ['版本' + number, row.change_summary].filter(Boolean).join(' · '),
    created: date(row),
  }
}

function revisions(
  p: Project,
  rows: Row[],
  pages: Map<string, Page>,
  topics: Map<string, string>,
  issues: string[],
) {
  let orphans = 0
  const revisions = [...rows].sort(
    (a, b) => Number(b.revision_number) - Number(a.revision_number) || date(b) - date(a),
  )
  for (const row of revisions) {
    const page = pages.get(row.page_id)
    const saved = version(row, (page && topics.get(page.row.research_interest_id)) || '')
    if (page) {
      ;(page.note.versions ??= []).push(saved)
    } else {
      // A detached revision is still readable. Never attach it by title alone.
      const note: Note = {
        id: key('wiki-detached', row),
        modified: saved.created,
        text: joined(saved.text, saved.label),
      }
      const references = noteLinks(note).links
      if (references.length) note.ambiguousLinks = references
      p.notes.push(note)
      orphans++
    }
  }
  if (orphans) issues.push(orphans + ' 条 Wiki 历史版本缺少所属页面，已单独保存为笔记。')
  return revisions.length
}

export function importKnowledge(project: Project, rows: Legacy['rows'], issues: string[]): number {
  const surveys = importSurveys(project, rows, issues)
  if (!rows.wiki_pages?.length && !rows.wiki_page_revisions?.length && !rows.wiki_page_links?.length)
    return surveys
  const topics = new Map((rows.research_interests ?? []).map((r) => [r.id, slug(r.topic?.slice(0, 96))]))
  const pages = new Map<string, Page>()
  // Keep existing title links stable if the Wiki introduces duplicate names.
  anchorAll(project.notes)
  for (const row of rows.wiki_pages ?? []) {
    const name = slug(row.slug)
    const note: Note = {
      id: key('wiki', row),
      text: text(row, topics.get(row.research_interest_id) || ''),
      modified: date(row),
      fileName: name && name.length <= 220 ? name + '.md' : undefined,
    }
    project.notes.push(note)
    pages.set(row.id, { row, note })
  }
  const versions = revisions(project, rows.wiki_page_revisions ?? [], pages, topics, issues)
  const links = wikiLinks(pages, rows.wiki_page_links ?? [], issues)
  return surveys + pages.size + versions + links
}
