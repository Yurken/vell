import type { Paper, Project, Source } from '../../shared/model'
import type { importLibrary } from './legacyLibrary'
import { date, joined, key, tags, type Legacy, type Row } from './legacyShared'

type Annotation = NonNullable<Paper['annotations']>[number]
type Library = ReturnType<typeof importLibrary>
// Old reader highlights use normalized { x, y, w, h } rectangles, sometimes one per line.
function rectangles(raw: string): NonNullable<Source['rect']>[] {
  try {
    const value = JSON.parse(raw)
    if (
      !Array.isArray(value) ||
      value.length > 256 ||
      !value.every(
        (r) =>
          r &&
          [r.x, r.y, r.w, r.h].every(Number.isFinite) &&
          r.x >= 0 &&
          r.y >= 0 &&
          r.w > 0 &&
          r.h > 0 &&
          r.x + r.w <= 1.000001 &&
          r.y + r.h <= 1.000001,
      )
    )
      return []
    return value.map(({ x, y, w, h }) => ({ x, y, w, h }))
  } catch {
    return []
  }
}

function appearance(row: Row, drawable: boolean) {
  const style = row.style
  const text = style === 'highlight' || style === 'underline' || style === 'strike'
  let kind: Annotation['kind']
  if (text || style === 'ellipse') kind = style
  if (style === 'rect' || style === 'rounded') kind = 'rectangle'
  const ink = row.highlight_color
  let color: Annotation['color']
  if (ink === 'green' || ink === 'blue' || ink === 'purple') color = ink
  if (ink === 'yellow') color = 'amber'
  if (ink === 'pink') color = 'rose'
  // Keep the old vocabulary for styles with no exact Vell representation.
  const original = [
    style && (!drawable || !kind || style === 'rounded') ? '样式 ' + style : '',
    ink && (!drawable || !color || ink === 'pink') ? '颜色 ' + ink : '',
    row.fill_color && row.fill_color !== 'none' ? '填充 ' + row.fill_color : '',
  ].filter(Boolean)
  return { text, kind, color, original }
}

export function importNotes(project: Project, rows: Legacy['rows'], library: Library, issues: string[]) {
  let annotations = 0,
    detached = 0,
    adjusted = 0
  // Limit expansion when many notes refer to a large title or multi-line quote.
  let remaining = 64 * 1024 * 1024
  function reserve(chars: number) {
    remaining -= chars
    if (remaining < 0) throw Error('笔记展开后超过 64 MiB，请分批导入。')
  }
  function note(id: string, row: Row, text: string, source?: Source) {
    reserve(text.length)
    project.notes.push({ id: key(id, row), text, source, modified: date(row) })
  }
  for (const row of rows.papers ?? []) {
    if (row.notes) note('paper', row, joined(library.titles.get(row.id), row.notes))
  }
  for (const row of rows.knowledge_notes ?? []) {
    const topic = library.topics.get(row.research_interest_id)?.name
    note('knowledge', row, joined(row.title, topic, row.content, tags(row.tags)))
  }
  for (const table of ['paper_notes', 'paper_corpus'])
    for (const row of rows[table] ?? []) {
      const page = Number(row.page)
      const paper = library.papers.get(row.paper_id)
      const quote = row.highlight_text || row.text || ''
      const hasPage = Number.isSafeInteger(page) && page > 0
      const source: Source | undefined = paper && hasPage ? { paperId: paper.id, page, quote } : undefined
      if (!source) detached++
      const label = source
        ? ''
        : [library.titles.get(row.paper_id) || '原文未关联', hasPage ? '第 ' + page + ' 页' : '']
            .filter(Boolean)
            .join(' · ')
      const coords =
        row.highlight_positions && row.highlight_positions !== '[]' ? row.highlight_positions : ''
      const rects = coords && source ? rectangles(coords) : []
      // Text without rectangles can still be located by exact quote. The
      // reader only highlights an unambiguous occurrence on the given page.
      const quoted = !!source && !!quote.trim() && ['highlight', 'strike', 'underline'].includes(row.style)
      const { text, kind, color, original } = appearance(row, quoted || !!rects.length)
      if (original.length) adjusted++
      if (coords && !rects.length) annotations++
      if (source && paper && (rects.length || quoted)) {
        if (rects.length) {
          source.rect = rects[0]
          if (text) source.textRegion = true
        }
        const id = key(table, row)
        const anchors = rects.length ? rects.map((rect) => ({ ...source, rect })) : [source]
        reserve((quote.length + (row.content?.length || 0) + id.length + 200) * anchors.length)
        anchors.forEach((anchor, i) => {
          ;(paper.annotations ??= []).push({
            id: id + '-' + i,
            source: anchor,
            note: row.content || '',
            kind,
            color,
          })
        })
      }
      note(
        table,
        row,
        joined(
          label,
          quote,
          row.content || row.note,
          tags(row.tags),
          original.length ? '旧版批注 · ' + original.join(' · ') : '',
          coords && !rects.length ? '旧版批注坐标\n' + coords : '',
        ),
        source,
      )
    }
  if (annotations) issues.push(annotations + ' 条批注保留原坐标文本，请核对原页位置。')
  if (detached) issues.push(detached + ' 条摘录没有可定位的原文，保留为独立笔记。')
  if (adjusted) issues.push(adjusted + ' 条批注的样式或颜色无法完全还原，原始属性已记入笔记。')
}
