import type { Block } from '../../shared/model'
import { validAttachment } from '../backup/inventory'
import { areaRect } from '../reader/annotations'

export type FigureInput = Pick<
  Block,
  'image' | 'source' | 'section' | 'figure' | 'runId' | 'embedded' | 'web'
>

// A cited experiment need not own a PNG imported with a manuscript.
export function runImage(block: Pick<Block, 'image' | 'embedded'>) {
  return block.embedded === true ? undefined : block.image
}

function validRegion(source: Block['source']) {
  return !!(
    source?.paperId &&
    Number.isSafeInteger(source.page) &&
    source.page > 0 &&
    !source.textRegion &&
    source.rect &&
    areaRect(source.rect, 1, 1)
  )
}

// Attachment hashes and bytes are checked separately. Validate the same placement in
// the manifest, the reader and Word before choosing a source for the pixels.
export function validImageBlock(block: FigureInput) {
  const { image, source, embedded, runId } = block
  if (image?.kind !== 'png' || block.figure !== true || block.section || block.web) return false
  if (embedded === undefined) return !!runId && !source
  if (embedded !== true || runId === '') return false
  return !source || validRegion(source)
}

// A missing caption need not prevent managing evidence. A broken image reference
// cannot stand in for body text, even if the block still has a PDF locator.
export function hasFigure(block: FigureInput) {
  if (!block.figure || block.section || block.web) return false
  return block.image || block.embedded !== undefined
    ? validImageBlock(block) && validAttachment(block.image)
    : validRegion(block.source)
}

export function canCite(block: Block | undefined): block is Block {
  return (
    !!block && !block.section && (!!block.text.trim() || !!block.referenceIds?.length || hasFigure(block))
  )
}

export function blockPreview(block: Block, limit = block.text.length, start = 0) {
  if (!block.text.trim()) return hasFigure(block) ? '插图' : '空白段落'
  return (start ? '…' : '') + block.text.slice(start, start + limit)
}

export function imageFile(block: FigureInput) {
  if (!block.image || !validImageBlock(block))
    throw Error(
      block.embedded !== undefined ? '嵌入插图信息无效，请检查文稿副本。' : '实验插图关联无效，请重新插入。',
    )
  return block.image
}
