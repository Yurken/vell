import { citedPages, type Draft, type Project, type Reference } from '../../shared/model'
import { publicAddress, referenceText } from '../web/address'
import { references } from '../writing/shared'
import { imageFile } from '../writing/figureRules'
import { wordPixels } from '../tools/scaleFigure'
import { wordDocument, type Manuscript } from './document'
import { embeddedFigure, wordPackage, type Figure } from './package'

function bibliographicEntry(ref: Reference, index: number) {
  const url = ref.url ? publicAddress(ref.url) : ''
  if (!ref.title.trim() && !ref.doi.trim() && !url) {
    throw Error(`第 ${index + 1} 条参考文献缺少题名或出处，请先补全。`)
  }
  return referenceText({
    id: ref.id,
    title: ref.title.trim(),
    authors: ref.authors.trim(),
    venue: ref.venue?.trim(),
    year: ref.year.trim(),
    doi: ref.doi.trim(),
    url,
    accessed: ref.accessed?.trim(),
  })
}

// Only manuscript text and bibliographic metadata cross into WordprocessingML.
// In particular, neither source.quote nor run, note or chat content is used.
function manuscript(project: Project, draft: Draft): Manuscript {
  const refs = references(project, draft)
  const numbers = new Map(refs.map((entry, index) => [entry.id, index + 1]))
  const blocks = draft.blocks.map((block, index) => {
    const numberFor = (id: string) => {
      const number = id && numbers.get(id)
      if (!number) throw Error(`第 ${index + 1} 段的引用缺少来源，请先核对。`)
      return number
    }
    const citations = citedPages(block).map(({ paperId, page }) => {
      if (!Number.isSafeInteger(page) || page < 1) throw Error(`第 ${index + 1} 段的引用页码无效，请先核对。`)
      return { number: numberFor(paperId), page }
    })
    return {
      text: block.text,
      heading: !!block.section,
      citations: block.web ? [{ number: numberFor(block.web.id) }, ...citations] : citations,
    }
  })
  return { title: draft.title, blocks, bibliography: refs.map(bibliographicEntry) }
}

export async function exportWord(project: Project, draft: Draft): Promise<Uint8Array> {
  const content = manuscript(project, draft)
  const figures = new Map<number, Figure>()
  if (draft.blocks.some((block) => block.figure || block.image || block.embedded !== undefined)) {
    for (const block of draft.blocks) {
      if (block.image || block.embedded !== undefined) {
        imageFile(block)
        continue
      }
      if (!block.figure) continue
      const area = block.source?.rect
      if (
        !area ||
        !(
          area.x >= 0 &&
          area.y >= 0 &&
          area.w > 0 &&
          area.h > 0 &&
          area.x + area.w <= 1.000001 &&
          area.y + area.h <= 1.000001
        )
      ) {
        throw Error('插图缺少有效选区，请重新框选。')
      }
    }
    const { draftFigures } = await import('../writing/figures')
    const rendered = await draftFigures(draft, 'word')
    for (const [index, block] of draft.blocks.entries()) {
      if (!block.figure) continue
      const crop = rendered.get(index)
      if (!crop) throw Error('第 ' + (index + 1) + ' 段插图未能生成，请检查原件。')
      if (crop.width * crop.height > wordPixels)
        throw Error('第 ' + (index + 1) + ' 段插图超过 Word 的单图上限，请缩小至 400 万像素以内。')
      figures.set(index, embeddedFigure(figures.size + 1, crop))
    }
  }
  return wordPackage(wordDocument(content, figures), figures)
}
