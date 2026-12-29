export const tableColumns = 64

// The first item of original is the header. Data rows retain their original
// quoting and embedded line breaks so experiments can keep a verbatim log.
export function parseDelimited(text: string, delimiter: ',' | '\t', maxRows: number, strict = false) {
  const value = text.replace(/^\uFEFF/, '')
  const rows: string[][] = [],
    original: string[] = []
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false,
    begin = 0
  for (let i = 0; i <= value.length; i++) {
    const c = value[i] ?? '\n'
    if (quoted) {
      if (c !== '"') field += c
      else if (value[i + 1] === '"') {
        field += c
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === delimiter || c === '\n' || c === '\r') {
      row.push(field.trim())
      if (row.length > tableColumns) throw new Error(`表格超过 ${tableColumns} 列，请只保留需要的字段。`)
      field = ''
      closed = false
      if (c !== delimiter) {
        if (row.some(Boolean) || (strict && row.length > 1)) {
          rows.push(row)
          original.push(value.slice(begin, i))
          if (rows.length > maxRows + 1) throw new Error(`单次最多导入 ${maxRows} 条记录。`)
        }
        if (c === '\r' && value[i + 1] === '\n') i++
        row = []
        begin = i + 1
      }
    } else if (closed) {
      if (c !== ' ' && c !== '\t') throw new Error('引号后存在无效字符，请检查表格格式。')
    } else if (c === '"' && !field) quoted = true
    else if (strict && c === '"') throw new Error('引号应成对包裹整个单元格。')
    else field += c
  }
  if (quoted) throw new Error('引号未闭合，请检查表格格式。')
  const headers = rows.shift()
  if (!headers || !rows.length) throw new Error('需要表头和至少一行数据。')
  if (headers.some((h) => !h || h.length > 120) || new Set(headers).size !== headers.length) {
    throw new Error('列名应唯一且不能为空，最长 120 字。')
  }
  return { headers, rows, original }
}
