import type { Reference } from '../../shared/model'

export function publicAddress(raw: string) {
  if (!raw.trim() || raw.length > 2048 || /\p{Cc}/u.test(raw)) return ''
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return ''
    const hostname = url.hostname.toLowerCase()
    if (
      !hostname.includes('.') ||
      hostname.endsWith('.local') ||
      /^[0-9.]+$/.test(hostname) ||
      hostname.includes(':')
    )
      return ''
    url.hash = ''
    const id = url.searchParams.get('id')
    url.search = ''
    if (hostname === 'openreview.net' && url.pathname === '/forum' && id && /^[A-Za-z0-9_-]{1,200}$/.test(id))
      url.searchParams.set('id', id)
    return url.href
  } catch {
    return ''
  }
}

export function referenceText(f: Reference) {
  return [
    f.authors,
    f.title,
    f.venue,
    f.year,
    f.doi && 'DOI: ' + f.doi,
    f.url,
    f.accessed && '访问日期 ' + f.accessed,
  ]
    .filter(Boolean)
    .join('. ')
}
export function webDescription(f: Reference) {
  return [f.title, f.url || '本地网页', f.accessed && '访问日期 ' + f.accessed].filter(Boolean).join(' · ')
}
