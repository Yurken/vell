export type Row = Record<string, string>
export type Legacy = {
  edition: 'com.xiaoyan.desktop' | 'com.researchcopilot.desktop'
  token: string
  bytes: number
  rows: Record<string, Row[]>
  counts: Record<string, number>
}

export const key = (table: string, row: Row) => 'xy-' + table + '-' + encodeURIComponent(row.id)
export function date(row: Row) {
  const raw = row.updated_at || row.created_at || ''
  const time = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw)
  return Number.isFinite(time) ? time : 0
}
export function tags(value = '') {
  try {
    const items = JSON.parse(value)
    if (Array.isArray(items) && items.every((x) => typeof x === 'string')) return items.join(', ')
  } catch {
    /* Older rows also store plain strings. */
  }
  return value
}
export const joined = (...fields: (string | undefined)[]) => fields.filter(Boolean).join('\n\n')
