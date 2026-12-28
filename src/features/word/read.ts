import { readBody } from './readPackage'
import { readParagraphs } from './readParagraphs'
import { wordNamespace } from './styles'

export type WordImport = {
  title?: string
  blocks: { text: string; section?: boolean }[]
  warnings: string[]
}

const strictWord = 'http://purl.oclc.org/ooxml/wordprocessingml/main'

export function readWord(bytes: Uint8Array): WordImport {
  const warnings = new Set(['仅保留正文文字和标题。字体、列表编号、页眉页脚及页面版式不会导入。'])
  const xml = readBody(bytes, warnings)
  if (/<!\s*(?:DOCTYPE|ENTITY)\b|<\?(?!xml(?:\s|\?>))/iu.test(xml))
    throw new Error('DOCX 正文含有不支持的 XML 声明或处理指令。')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const ns = root.namespaceURI
  if (
    doc.getElementsByTagNameNS('*', 'parsererror').length ||
    root.localName !== 'document' ||
    (ns !== wordNamespace && ns !== strictWord)
  )
    throw new Error('DOCX 正文格式无效。')
  const bodies = doc.getElementsByTagNameNS(ns, 'body')
  if (bodies.length !== 1 || bodies[0].parentElement !== root) throw new Error('未找到有效的 Word 正文。')
  const content = readParagraphs(bodies[0], ns, warnings)
  if (!content.blocks.length) throw new Error('没有可编辑的正文文字。扫描件请先识别文字。')
  return { ...content, warnings: [...warnings] }
}
