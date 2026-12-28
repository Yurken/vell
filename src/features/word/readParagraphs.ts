import type { WordImport } from './read'

const images = '未导入插图、文本框和嵌入对象。'
const fields = '引文、书目和域仅保留显示文字，Zotero 等引用关联需重新建立。'
const notes = '未导入脚注和尾注。'
const edits = '只保留当前可见文字，未导入删除内容、隐藏文字和修订历史。'
const containers = new Set(['body', 'customXml', 'smartTag', 'sdt', 'sdtContent', 'dir', 'bdo', 'tc'])
const special: Record<string, string> = { tab: '\t', ptab: '\t', br: '\n', cr: '\n', noBreakHyphen: '\u2011' }

function child(parent: Element | undefined, tag: string) {
  if (!parent) return
  for (let node = parent.firstElementChild; node; node = node.nextElementSibling) {
    if (node.namespaceURI === parent.namespaceURI && node.localName === tag) return node
  }
}
function value(element?: Element, attribute = 'val') {
  return element?.getAttributeNS(element.namespaceURI, attribute) ?? element?.getAttribute(attribute) ?? ''
}
function hidden(props?: Element) {
  return ['vanish', 'webHidden', 'specVanish'].some((name) => {
    const flag = child(props, name)
    return flag && !/^(?:0|off|false|no)$/i.test(value(flag))
  })
}
function paragraphStyle(props?: Element) {
  const style = value(child(props, 'pStyle'))
    .normalize('NFKC')
    .replace(/[\s_-]+/g, '')
    .toLowerCase()
  const title = /^(?:title|documenttitle|文档标题|标题|题名)$/.test(style)
  const heading =
    title ||
    /^(?:heading|标题|章节标题)(?:[1-9]|[一二三四五六七八九])?$/.test(style) ||
    /^[0-8]$/.test(value(child(props, 'outlineLvl')))
  return { title, heading, bibliography: /^(bibliography|参考文献)$/.test(style) }
}

export function readParagraphs(
  body: Element,
  ns: string,
  warnings: Set<string>,
): Omit<WordImport, 'warnings'> {
  const blocks: WordImport['blocks'] = []
  let title: string | undefined
  // A bibliography can be one field spanning several paragraphs. Only the
  // result after the separator is visible, including nested field results.
  const fieldResults: boolean[] = []
  function field(node: Element) {
    warnings.add(fields)
    const kind = value(node, 'fldCharType')
    if (kind === 'begin') fieldResults.push(false)
    else if (kind === 'separate' && fieldResults.length) fieldResults[fieldResults.length - 1] = true
    else if (kind === 'end') fieldResults.pop()
    if (fieldResults.length > 96) throw new Error('Word 域嵌套过深，请将域转为文字后重试。')
  }

  function walk(node: Element, depth: number, text?: string[]) {
    if (depth > 96) throw new Error('DOCX 正文结构过于复杂，请拆分文稿后重试。')
    const tag = node.localName
    if (node.namespaceURI !== ns) {
      if (tag === 'oMath' || tag === 'oMathPara') warnings.add('未导入公式。')
      if (tag === 'AlternateContent') warnings.add(images)
      return
    }
    function children(parts = text) {
      for (let c = node.firstElementChild; c; c = c.nextElementSibling) walk(c, depth + 1, parts)
    }
    if (containers.has(tag)) return children()
    switch (tag) {
      case 'p': {
        if (text) return
        const props = child(node, 'pPr')
        if (hidden(child(props, 'rPr'))) {
          warnings.add(edits)
          return
        }
        const parts: string[] = []
        children(parts)
        const line = parts.join('')
        if (!line.trim()) return
        const style = paragraphStyle(props)
        if (style.bibliography) warnings.add(fields)
        if (!blocks.length && !title && style.title) title = line.trim()
        else blocks.push(style.heading ? { text: line, section: true } : { text: line })
        return
      }
      case 'r':
        if (hidden(child(node, 'rPr'))) {
          warnings.add(edits)
          return
        }
        return children()
      case 'fldChar':
        return field(node)
      case 'instrText':
        warnings.add(fields)
        return
      case 'fldSimple':
        warnings.add(fields)
        return children()
      case 'hyperlink':
        warnings.add('超链接仅保留显示文字。')
        return children()
      case 'ins':
      case 'moveTo':
        warnings.add(edits)
        return children()
      case 'del':
      case 'delText':
      case 'moveFrom':
        warnings.add(edits)
        return
      case 'footnoteReference':
      case 'endnoteReference':
        warnings.add(notes)
        return
      case 'commentRangeStart':
      case 'commentReference':
        warnings.add('未导入批注。')
        return
      case 'drawing':
      case 'pict':
      case 'object':
      case 'txbxContent':
      case 'altChunk':
        warnings.add(images)
        return
      case 'tbl':
        warnings.add('表格内容已按单元格顺序转为普通段落。')
        return children()
      case 'tr':
        if (child(child(node, 'trPr'), 'del')) {
          warnings.add(edits)
          return
        }
        return children()
    }
    if (!text || node.parentElement?.localName !== 'r' || fieldResults.includes(false)) return
    if (tag === 't') {
      // Never flatten arbitrary embedded markup, field instructions or alt text.
      for (let c = node.firstChild; c; c = c.nextSibling)
        if (c.nodeType === 3 || c.nodeType === 4) text.push(c.nodeValue ?? '')
    } else if (Object.hasOwn(special, tag)) text.push(special[tag])
  }
  walk(body, 0)
  return title ? { title, blocks } : { blocks }
}
