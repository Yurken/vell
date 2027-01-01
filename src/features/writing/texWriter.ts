import { citedPages, type Project, type Draft } from '../../shared/model'
import { publicAddress, referenceText } from '../web/address'
import { citationKeys, citeKey } from '../library/keys'
import { formatBib } from '../library/bibMetadata'
import { equationLabels, escapeTex, texId, texParagraph, texRevision } from './texSyntax'
import { references, figureLink } from './shared'
import type { SourceView } from './sourceDocument'
import { mainFile, readTexFile } from './texFiles'

type Library = Pick<Project, 'papers' | 'removedPapers'>

// Read one virtual file only. Do not expand includes or add Vell's private revision markers.
export function draftFileText(project: Project, draft: Draft, name = mainFile(draft)) {
  return name === mainFile(draft) ? asTex(project, draft, undefined, true) : readTexFile(draft, name)
}

export function customTex(d: Draft) {
  const markup =
    /\\(?:text(?:bf|it|sc|sl|sf|tt|color|normal|rm|up)|emph|underline|bfseries|itshape|rmfamily|sffamily|ttfamily|large|Large|LARGE|small|tiny|huge|Huge|fontsize|zihao|heiti|songti|kaiti|color|centering|noindent|vspace|hspace|section|subsection|subsubsection|newpage|linespread|setlength|begin\{(?:itemize|enumerate|abstract|align\*?|figure|table|flushleft|flushright|quote)\})/
  // Attaching a bibliography alone must not change how ordinary prose is escaped.
  const projectCommand =
    /\\(?:input|include|bibliography|addbibresource|bibitem|cite[tp]?|parencite|textcite|autocite|nocite)\b/
  return (
    !!d.tex ||
    markup.test(d.title) ||
    d.blocks.some((b) => markup.test(b.text) || (!!d.texProject?.files.length && projectCommand.test(b.text)))
  )
}

export function asBib(p: Project, draft: Draft) {
  const refs = references(p, draft)
  const keys = citationKeys(refs)
  return refs.map((f) => formatBib(f, keys.get(f.id)!, escapeTex)).join('\n\n')
}

// The editor shows generated lines around the editable title, sections and paragraphs.
// Tool exports use local citation numbers and omit all revision and storage identifiers.
export function texLayout(p: Library, draft: Draft, figures?: Map<number, string>, portable = false) {
  const refs = references(p, draft)
  const keys = portable ? new Map(refs.map((ref, i) => [ref.id, 'ref' + (i + 1)])) : citationKeys(refs)
  const blocks = draft.blocks.map((b, i) => {
    const image = figureLink(b, i, figures)
    if (image && !/^figures\/[0-9]+-[0-9]+\.png$/.test(image)) throw Error('插图路径无效。')
    const graphics = image
      ? '\\begin{center}\\includegraphics[width=0.95\\linewidth,height=0.60\\textheight,keepaspectratio]{' +
        image +
        '}\\end{center}\n'
      : ''
    const key = (id: string) => keys.get(id) ?? (portable ? 'missing' : citeKey(id))
    let text = ''
    if (b.web) text += '\\cite{' + key(b.web.id) + '}'
    const pages = citedPages(b)
    for (const source of pages) {
      if (!Number.isSafeInteger(source.page) || source.page < 1) throw Error('引用页码无效。')
      text += '\\cite[p.~' + source.page + ']{' + key(source.paperId) + '}'
    }
    for (const id of new Set(b.referenceIds))
      if (!pages.some((s) => s.paperId === id)) text += '\\cite{' + key(id) + '}'
    return { graphics, citations: text }
  })
  const bibliography: string[] = []
  if (refs.length) {
    bibliography.push('\\begin{thebibliography}{' + refs.length + '}')
    for (const f of refs) {
      const meta = referenceText(portable && f.url ? { ...f, url: publicAddress(f.url) } : f)
      bibliography.push('\\bibitem{' + keys.get(f.id) + '} ' + escapeTex(meta))
    }
    bibliography.push('\\end{thebibliography}')
  }
  return {
    preamble: [
      '\\documentclass[UTF8,fontset=fandol]{ctexart}',
      '\\usepackage{amsmath,amssymb,booktabs}',
      ...(draft.blocks.some((b) => b.figure || b.image) ? ['\\usepackage{graphicx}'] : []),
    ].join('\n'),
    opening: '\\date{}\n\\begin{document}\n\\maketitle',
    blocks,
    bibliography,
    end: '\\end{document}',
  }
}

export function sourceView(
  p: Library,
  draft: Draft,
  figures?: Map<number, string>,
  portable = false,
): SourceView {
  const layout = texLayout(p, draft, figures, portable)
  const head = draft.tex?.head ?? [layout.preamble, '\\title{' + draft.title + '}', layout.opening].join('\n')
  const tail = draft.tex?.tail ?? '\n\n' + layout.end
  let text = head
  const spans = draft.blocks.map((b, i) => {
    const { graphics, citations } = layout.blocks[i]
    const before = b.tex?.before ?? '\n\n' + (b.section ? '\\section{' : '')
    text += before + graphics
    const start = text.length
    text += b.text
    const end = text.length
    text += (b.tex?.after ?? (b.section ? '}' : '')) + citations
    return { id: b.id, start, end, text: b.text, graphics, citations }
  })
  const bibliography = layout.bibliography.length ? '\n\n' + layout.bibliography.join('\n') : ''
  return { text: text + bibliography + tail, spans, head, tail, bibliography }
}

export function asTex(p: Project, draft: Draft, figures?: Map<number, string>, portable = false) {
  if (customTex(draft)) return sourceView(p, draft, figures, portable).text
  const layout = texLayout(p, draft, figures, portable)
  const labels = equationLabels(draft.blocks)
  const lines = draft.blocks.map((b, i) => {
    const { graphics, citations } = layout.blocks[i]
    const body = graphics + texParagraph(b, labels).body
    const text = (b.section ? '\\section{' + body + '}' : body) + citations
    return portable ? text : '% vell:block=' + texId(b.id) + '\n' + text + '\n% vell:end'
  })
  return [
    '% XeLaTeX',
    ...(portable ? [] : ['% vell:draft=' + texRevision(draft)]),
    layout.preamble,
    '\\title{' + escapeTex(draft.title) + '}',
    layout.opening,
    [...lines, ...layout.bibliography].join('\n\n'),
    layout.end,
  ].join('\n')
}
