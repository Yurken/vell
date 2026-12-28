import { parse, type DefaultTreeAdapterTypes as Types } from 'parse5'
import { publicAddress } from './address'

const ignore = new Set([
  'head',
  'script',
  'style',
  'noscript',
  'iframe',
  'canvas',
  'svg',
  'nav',
  'form',
  'input',
  'button',
  'header',
  'footer',
  'aside',
  'video',
  'template',
  'object',
  'embed',
  'audio',
])
const block = new Set([
  'article',
  'section',
  'p',
  'li',
  'blockquote',
  'div',
  'br',
  'main',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'tr',
  'hr',
])
type Node = Types.Node
type Element = Types.Element
function attr(el: Element, name: string) {
  return el.attrs.find((x) => x.name === name)?.value.trim() ?? ''
}
const hidden = (el: Element) =>
  el.attrs.some((a) => a.name === 'hidden') ||
  attr(el, 'aria-hidden') === 'true' ||
  /(display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attr(el, 'style'))

function plain(root: Node) {
  const parts: string[] = []
  const stack: (Node | string)[] = [root]
  let size = 0
  while (stack.length && size < 250000) {
    const node = stack.pop()!
    if (typeof node === 'string') {
      parts.push(node)
      continue
    }
    if ('value' in node) {
      const text = node.value.replace(/\s+/gu, ' ')
      parts.push(text)
      size += text.length
      continue
    }
    if ('tagName' in node) {
      if (ignore.has(node.tagName) || hidden(node)) continue
      if (block.has(node.tagName)) {
        parts.push('\n')
        stack.push('\n')
      }
      if (node.tagName === 'td') parts.push(' ')
    }
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i])
  }
  return parts
    .join('')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n\n')
}

// A detached parse tree has no browsing context, resource loader, custom elements or script execution.
export function extractPage(html: string, requested = '') {
  if (new TextEncoder().encode(html).length > 2 * 1024 ** 2)
    throw Error('网页超过 2 MiB，请改为粘贴所需段落。')
  const tree = parse(html)
  const metadata = new Map<string, string[]>()
  let article: Element | undefined, main: Element | undefined, body: Element | undefined
  let name = '',
    canonical = '',
    heading = ''
  const stack: Node[] = [tree]
  let count = 0
  while (stack.length) {
    const n = stack.pop()!
    if (++count > 90000) throw Error('网页结构过于复杂，请直接粘贴正文。')
    if ('tagName' in n) {
      if (hidden(n)) continue
      if (n.tagName === 'title' && !name) name = plain(n)
      if (n.tagName === 'h1' && !heading) heading = plain(n)
      if (n.tagName === 'article' && !article) article = n
      if (n.tagName === 'main' && !main) main = n
      if (n.tagName === 'body') body = n
      if (n.tagName === 'link' && attr(n, 'rel').toLowerCase() === 'canonical') canonical = attr(n, 'href')
      if (n.tagName === 'meta') {
        const key = (attr(n, 'name') || attr(n, 'property')).toLowerCase()
        const content = attr(n, 'content').replace(/\s+/gu, ' ').slice(0, 4096)
        if (key && content) {
          const list = metadata.get(key) ?? []
          if (list.length < 100) list.push(content)
          metadata.set(key, list)
        }
      }
    }
    if ('childNodes' in n) for (let i = n.childNodes.length - 1; i >= 0; i--) stack.push(n.childNodes[i])
  }
  const field = (key: string) => metadata.get(key)?.[0] ?? ''
  const title = (field('citation_title') || field('og:title') || heading || name).slice(0, 600)
  const authors = (metadata.get('citation_author')?.join(' and ') || field('author')).slice(0, 2000)
  const year =
    (field('citation_publication_date') || field('citation_date') || field('article:published_time')).match(
      /(?:19|20)\d{2}/,
    )?.[0] ?? ''
  const doi = field('citation_doi')
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .slice(0, 240)
  const text =
    (article && plain(article)) ||
    (main && plain(main)) ||
    (body && plain(body)) ||
    field('description') ||
    field('og:description')
  if (!text) throw Error('没有找到可用正文，请粘贴网页中的文字。')
  return {
    url: publicAddress(requested || canonical || field('og:url')),
    title,
    authors,
    year,
    doi,
    text: text.slice(0, 240000),
    truncated: text.length > 240000,
  }
}
