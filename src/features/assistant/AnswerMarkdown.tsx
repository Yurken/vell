import { createElement, Fragment, lazy, memo, Suspense, useState, type ReactNode, type Ref } from 'react'
import { markdownParser, tableAlignment, tableCells, type MarkdownNode } from '../../shared/markdown'
import { openResource } from '../tools/useTools'
import { publicAddress } from '../web/address'
import './answerMarkdown.css'

const MarkdownMath = lazy(() => import('../../shared/MarkdownMath'))
const maxDepth = 32

// Models also use \(…\) and \[…\]. Only claim complete pairs outside code.
const answerParser = markdownParser.configure({
  parseInline: [
    {
      name: 'DelimitedMath',
      before: 'Escape',
      parse(cx, next, pos) {
        if (next !== 92) return -1
        const open = cx.char(pos + 1)
        if (open !== 40 && open !== 91) return -1
        const block = open === 91
        const sample = cx.slice(pos, Math.min(pos + 2052, cx.end))
        const end = sample.indexOf(block ? '\\]' : '\\)', 2)
        if (end < 3 || (!block && sample.slice(2, end).includes('\n'))) return -1
        return cx.addElement(cx.elt(block ? 'DisplayMath' : 'InlineMath', pos, pos + end + 2))
      },
    },
  ],
})

function AnswerLink({ url, children }: { url: string; children: ReactNode }) {
  const [failed, setFailed] = useState(false)
  if (!publicAddress(url)) return children
  return (
    <>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          event.preventDefault()
          void openResource(url).catch(() => setFailed(true))
        }}
      >
        {children}
      </a>
      {failed && <span role="alert">（无法打开链接，可复制地址 {url}）</span>}
    </>
  )
}

function pathBreaks(code: string) {
  // Allow long paths to wrap between components without inserting characters
  // into a selection. Bound the markup created for arbitrary model output.
  const parts = code.split(/(?<=[\\/])(?=[^\\/])/, 65)
  if (parts.length === 1 || parts.length === 65) return code
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}

function renderAnswer(source: string, keepInlineCode: boolean) {
  const raw = (node: MarkdownNode) => source.slice(node.from, node.to)

  // Lezer leaves ordinary text between the syntax nodes. Emit it as React
  // text, including unknown markup. Never load images or inject model HTML.
  function inline(node: MarkdownNode, depth = 0, inLink = false, from = node.from, to = node.to): ReactNode {
    if (depth > maxDepth) return raw(node)
    const parts: ReactNode[] = []
    for (let item = node.firstChild; item && item.from < to; item = item.nextSibling) {
      if (item.from < from) continue
      if (item.from > from) parts.push(source.slice(from, item.from))
      from = item.to
      if (item.name === 'QuoteMark' && source[from] === ' ') from++
      if (item.name.endsWith('Mark')) continue
      const content = span(item, depth + 1, inLink)
      if (keepInlineCode && item.name === 'InlineCode') {
        // An atomic inline box can otherwise put punctuation at the start of
        // the next line. Keep it outside <code> so copying the token stays exact.
        const end = Math.min(item.nextSibling?.from ?? to, to)
        while (from < end && /[，。；：、！？）】》”’.,;:!?)]/.test(source[from])) from++
        parts.push(
          <span key={item.from} className="answer-inline-code">
            {content}
            {source.slice(item.to, from)}
          </span>,
        )
      } else parts.push(<Fragment key={item.from}>{content}</Fragment>)
    }
    if (from < to) parts.push(source.slice(from, to))
    return parts
  }

  function span(node: MarkdownNode, depth: number, inLink: boolean): ReactNode {
    switch (node.name) {
      case 'StrongEmphasis':
        return <strong>{inline(node, depth, inLink)}</strong>
      case 'Emphasis':
        return <em>{inline(node, depth, inLink)}</em>
      case 'Strikethrough':
        return <del>{inline(node, depth, inLink)}</del>
      case 'InlineCode': {
        const rawCode = source.slice(node.firstChild!.to, node.lastChild!.from)
        const code = node.parent?.name === 'TableCell' ? rawCode.replaceAll('\\|', '|') : rawCode
        return <code>{keepInlineCode ? pathBreaks(code) : code}</code>
      }
      case 'Escape':
        return raw(node).slice(1)
      case 'HardBreak':
        return '\n'
      case 'TaskMarker':
        return raw(node) === '[ ]' ? '☐' : '☑'
      case 'InlineMath':
      case 'DisplayMath':
        return (
          <Suspense fallback={raw(node)}>
            <MarkdownMath text={raw(node)} block={node.name === 'DisplayMath'} />
          </Suspense>
        )
      case 'Image':
      case 'Link': {
        const [open, close] = node.getChildren('LinkMark')
        if (!close) return raw(node)
        if (node.name === 'Image') return source.slice(open.to, close.from) || '图片'
        // Preserve unlinked citations such as [1] and [第 3 页].
        const target = node.getChildren('URL').find((url) => url.from > close.to)
        if (!target) return raw(node)
        const url = raw(target).replace(/^<|>$/g, '')
        const label = open.to === close.from ? url : inline(node, depth, true, open.to, close.from)
        return inLink ? label : <AnswerLink url={url}>{label}</AnswerLink>
      }
      case 'URL':
      case 'Autolink': {
        const url = node.name === 'URL' ? raw(node) : raw(node).slice(1, -1)
        return inLink ? url : <AnswerLink url={url}>{url}</AnswerLink>
      }
      default:
        return raw(node)
    }
  }

  function table(node: MarkdownNode) {
    const align = tableAlignment(node, source)
    function row(line: MarkdownNode) {
      const Cell = line.name === 'TableHeader' ? 'th' : 'td'
      return (
        <tr key={line.from}>
          {tableCells(line).map(({ node, offset }, i) => (
            <Cell key={offset} scope={Cell === 'th' ? 'col' : undefined} style={{ textAlign: align[i] }}>
              {node && inline(node)}
            </Cell>
          ))}
        </tr>
      )
    }
    return (
      <div className="answer-table scroller">
        <table>
          <thead>{row(node.getChild('TableHeader')!)}</thead>
          <tbody>{node.getChildren('TableRow').map(row)}</tbody>
        </table>
      </div>
    )
  }

  function blocks(node: MarkdownNode, depth = 0): ReactNode {
    if (depth > maxDepth) return raw(node)
    return node.getChildren('Block').map((child) => {
      const key = child.from
      switch (child.name) {
        case 'BulletList':
          return <ul key={key}>{blocks(child, depth + 1)}</ul>
        case 'OrderedList':
          return (
            <ol key={key} start={parseInt(raw(child), 10)}>
              {blocks(child, depth + 1)}
            </ol>
          )
        case 'ListItem':
          return <li key={key}>{blocks(child, depth + 1)}</li>
        case 'Blockquote':
          return <blockquote key={key}>{blocks(child, depth + 1)}</blockquote>
        case 'HorizontalRule':
          return <hr key={key} />
        case 'CodeBlock':
        case 'FencedCode':
          return (
            <pre key={key} className="scroller">
              <code>{child.getChildren('CodeText').map(raw).join('')}</code>
            </pre>
          )
        case 'Table':
          return <Fragment key={key}>{table(child)}</Fragment>
        case 'Task':
        case 'Paragraph':
          return <p key={key}>{inline(child)}</p>
        default:
          if (/^(ATX|Setext)Heading[1-6]$/.test(child.name))
            return createElement('h' + child.name.at(-1), { key }, inline(child))
          return <p key={key}>{raw(child)}</p>
      }
    })
  }

  // Very deeply nested delimiters can exhaust the parser's stack before
  // the render depth limit applies. Keep the original reply readable.
  try {
    return blocks(answerParser.parse(source).topNode)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return <p>{source}</p>
  }
}

type Props = { text: string; ref?: Ref<HTMLDivElement>; keepInlineCode?: boolean }

export const AnswerMarkdown = memo(function AnswerMarkdown({ text, ref, keepInlineCode = false }: Props) {
  return (
    <div className="answer-markdown" ref={ref}>
      {renderAnswer(text.replace(/\r\n?/g, '\n'), keepInlineCode)}
    </div>
  )
})
