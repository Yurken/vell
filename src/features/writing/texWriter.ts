import { citedPages, type Project, type Draft } from '../../shared/model'
import { referenceText } from '../web/address'
import { citationKeys, citeKey } from '../library/keys'
import { formatBib } from '../library/bibMetadata'
import { equationLabels, escapeTex, texId, texParagraph, texRevision } from './texSyntax'
import { references, figureLink } from './shared'

export function asBib(p: Project, draft: Draft) {
  const refs = references(p, draft)
  const keys = citationKeys(refs)
  return refs.map((f) => formatBib(f, keys.get(f.id)!, escapeTex)).join('\n\n')
}
export function asTex(p: Project, draft: Draft, figures?: Map<number, string>) {
  const refs = references(p, draft)
  const keys = citationKeys(refs)
  const labels = equationLabels(draft.blocks)
  const lines = draft.blocks.map((b, i) => {
    let text = texParagraph(b, labels).body
    const image = figureLink(b, i, figures)
    if (image && !/^figures\/[0-9]+-[0-9]+\.png$/.test(image)) throw Error('插图路径无效。')
    if (image)
      text =
        '\\begin{center}\\includegraphics[width=0.88\\linewidth,height=0.42\\textheight,keepaspectratio]{' +
        image +
        '}\\end{center}\n' +
        text
    if (b.section) text = '\\section{' + text + '}'
    if (b.web) text += '\\cite{' + keys.get(b.web.id) + '}'
    const pages = citedPages(b)
    for (const source of pages) {
      if (!Number.isSafeInteger(source.page) || source.page < 1) throw Error('引用页码无效。')
      text += '\\cite[p.~' + source.page + ']{' + (keys.get(source.paperId) ?? citeKey(source.paperId)) + '}'
    }
    for (const id of new Set(b.referenceIds))
      if (!pages.some((s) => s.paperId === id)) text += '\\cite{' + (keys.get(id) ?? citeKey(id)) + '}'
    return '% vell:block=' + texId(b.id) + '\n' + text + '\n% vell:end'
  })
  if (refs.length) {
    lines.push('\\begin{thebibliography}{' + refs.length + '}')
    for (const f of refs) {
      const meta = referenceText(f)
      lines.push('\\bibitem{' + keys.get(f.id) + '} ' + escapeTex(meta))
    }
    lines.push('\\end{thebibliography}')
  }
  return [
    '% XeLaTeX',
    '% vell:draft=' + texRevision(draft),
    '\\documentclass[UTF8]{ctexart}',
    '\\usepackage{amsmath,amssymb,booktabs}',
    ...(draft.blocks.some((b) => b.figure || b.image) ? ['\\usepackage{graphicx}'] : []),
    '\\title{' + escapeTex(draft.title) + '}',
    '\\date{}',
    '\\begin{document}',
    '\\maketitle',
    lines.join('\n\n'),
    '\\end{document}',
  ].join('\n')
}
