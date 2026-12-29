type Action = 'bold' | 'italic' | 'code' | 'continue'
type Edit = { text: string; start: number; end: number }

function inFence(before: string) {
  let fence = ''
  for (const [, mark, tail] of before.matchAll(/^[ \t]*(?:>[ \t]*)*(`{3,}|~{3,})(.*)$/gm)) {
    if (fence) {
      if (mark.startsWith(fence) && !tail.trim()) fence = ''
    } else if (mark[0] === '~' || !tail.includes('`')) fence = mark
  }
  return !!fence
}

function continueLine(text: string, caret: number): Edit | undefined {
  if (!caret || (caret < text.length && text[caret] !== '\n' && !text.startsWith('\r\n', caret))) return
  const from = text.lastIndexOf('\n', caret - 1) + 1
  const line = text.slice(from, caret)
  const prefix = /^[ \t]*(?:>[ \t]*)*/.exec(line)![0]
  const quoted = prefix.includes('>')
  const body = line.slice(prefix.length)
  if (/^([*-])(?:[ \t]*\1){2,}[ \t]*$/.test(body)) return
  const list = /^([-*+]|(\d{1,9})[.)])([ \t]+)(?:\[[ xX]\]([ \t]+|$))?/.exec(body)
  if ((!list && !quoted) || inFence(text.slice(0, caret))) return

  let next = prefix
  if (list) {
    const [, bullet, number, gap, taskGap] = list
    next += number ? String(Number(number) + 1).padStart(number.length, '0') + bullet.at(-1) : bullet
    next += gap
    if (taskGap !== undefined) next += '[ ]' + taskGap
  } else if (prefix.endsWith('>')) next += ' '

  const empty = !body.slice(list?.[0].length ?? 0).trim()
  const left = empty
    ? text.slice(0, from) + (quoted && list ? prefix : '')
    : text.slice(0, caret) + (text.includes('\r\n') ? '\r\n' : '\n') + next
  return { text: left + text.slice(caret), start: left.length, end: left.length }
}

export function markdownEdit(text: string, start: number, end: number, action: Action): Edit | undefined {
  if (start < 0 || start > end || end > text.length) return
  if (action === 'continue') return start === end ? continueLine(text, start) : undefined

  const before = text.slice(0, start)
  const after = text.slice(end)
  const selection = text.slice(start, end)
  const replace = (left: string, value: string, right: string) => ({
    text: left + value + right,
    start: left.length,
    end: left.length + value.length,
  })
  let open = action === 'bold' ? '**' : '*'
  let close = open
  if (action === 'code') {
    // A code span needs a longer delimiter than every run of backticks it contains.
    let size = 1
    for (const [run] of selection.matchAll(/`+/g)) size = Math.max(size, run.length + 1)
    const ticks = '`'.repeat(size)
    const pad = /^`|`$/.test(selection) ? ' ' : ''
    open = ticks + pad
    close = pad + ticks
  }
  // Italic toggles one star on either side without splitting a bold pair.
  const boldOnly = action === 'italic' && before.endsWith('**') && !before.endsWith('***')
  if (!boldOnly && before.endsWith(open) && after.startsWith(close))
    return replace(before.slice(0, -open.length), selection, after.slice(close.length))

  // Also accept a selection that includes the Markdown delimiters.
  const marker = action === 'code' ? /^`+/.exec(selection)?.[0] : open
  if (
    marker &&
    selection.length >= marker.length * 2 &&
    selection.startsWith(marker) &&
    selection.endsWith(marker)
  ) {
    const inner = selection.slice(marker.length, -marker.length)
    if (!inner.includes(marker)) return replace(before, inner, after)
  }
  return replace(before + open, selection, close + after)
}
