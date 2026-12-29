import type { ResponseContent } from '../submission/reviewState'
import { wordDocument, type Manuscript } from './document'
import { wordPackage } from './package'

export function exportResponseWord(content: ResponseContent) {
  if (!content.sections.length) throw Error('没有可导出的回复。')
  const manuscript: Manuscript = {
    title: content.title,
    blocks: content.sections.map(({ kind, text }) => ({
      text,
      heading: kind === 'label' ? 'secondary' : kind === 'opinion',
      citations: [],
    })),
    bibliography: [],
  }
  const figures = new Map()
  return wordPackage(wordDocument(manuscript, figures), figures)
}
