import rules from './texMacros.txt?raw'

// Rust reads the same arity table. No user-defined commands or control sequences.
const macros = new Map<string, number>()
for (const row of rules.trim().split(/\r?\n/)) {
  const [arity, ...names] = row.split(' ')
  for (const name of names) macros.set(name, Number(arity))
}

export function safeMath(text: string) {
  if (text.length > 1024 || /[^ -~]/.test(text)) return false
  let at = 0
  function spaces() {
    while (text[at] === ' ') at++
  }
  function group(depth: number): boolean {
    spaces()
    return depth <= 8 && text[at++] === '{' && expression(depth) && text[at++] === '}'
  }
  function atom(depth: number): boolean {
    spaces()
    if (at >= text.length) return false
    if (text[at] === '{') return group(depth + 1)
    const char = text[at++]
    if (char !== '\\') return /[A-Za-z0-9+*/=.,:;!()[\]|<>-]/.test(char)
    const begin = at
    while (at < text.length && /[A-Za-z]/.test(text[at])) at++
    if (begin === at) return at < text.length && ',;!%'.includes(text[at++])
    const count = macros.get(text.slice(begin, at))
    if (count === undefined) return false
    for (let i = 0; i < count; i++) if (!group(depth + 1)) return false
    return true
  }
  function expression(depth: number): boolean {
    let any = false
    spaces()
    while (at < text.length && text[at] !== '}') {
      if (!atom(depth)) return false
      any = true
      spaces()
      let scripts = ''
      while (text[at] === '_' || text[at] === '^') {
        if (scripts.includes(text[at])) return false
        scripts += text[at++]
        if (!atom(depth)) return false
        spaces()
      }
    }
    return any
  }
  return expression(0) && at === text.length
}
