import type { AnnotationLink } from '../../shared/model'
import { annotationText } from './captions'
import type { PdfAnnotation } from './shared'

export function annotationExcerpt(entry: PdfAnnotation): AnnotationLink {
  return { id: entry.id, paperId: entry.source.paperId, field: 'excerpt', text: annotationText(entry) }
}
