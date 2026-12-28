import type { Deadline } from './agenda'

const utf8 = new TextEncoder()
const crlf = '\r\n'

// RFC 5545 limits physical lines to 75 octets including a continuation space.
function fold(line: string) {
  let result = '',
    width = 0
  for (const char of line) {
    const size = utf8.encode(char).length
    if (width + size > 75) {
      result += crlf + ' '
      width = 1
    }
    result += char
    width += size
  }
  return result
}
function escaped(text: string) {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').replace(/[\\,;]/gu, '\\$&')
}

// Key by project and item, not the date or title. Never expose raw backup IDs.
async function eventId(projectId: string, key: string) {
  const input = utf8.encode(JSON.stringify([projectId, key]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') + '@vell'
}

export async function agendaCalendar(
  projectId: string,
  rows: Deadline[],
  includeTitles = false,
  now = new Date(),
) {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z'
  const events = await Promise.all(
    rows.map(async ({ key, date, hit }) => {
      const title = includeTitles && hit.title
      const summary = hit.category + (title ? ' · ' + title : '')
      const next = new Date(Date.parse(date) + 86_400_000)
      return [
        'BEGIN:VEVENT',
        'UID:' + (await eventId(projectId, key)),
        'DTSTAMP:' + stamp,
        'DTSTART;VALUE=DATE:' + date.replaceAll('-', ''),
        next.getUTCFullYear() > 9999
          ? 'DURATION:P1D'
          : 'DTEND;VALUE=DATE:' + next.toISOString().slice(0, 10).replaceAll('-', ''),
        'CLASS:PRIVATE',
        'TRANSP:TRANSPARENT',
        fold('SUMMARY:' + escaped(summary)),
        'END:VEVENT',
      ]
    }),
  )
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vell//Research Agenda//ZH',
    'CALSCALE:GREGORIAN',
    ...events.flat(),
    'END:VCALENDAR',
    '',
  ].join(crlf)
}
