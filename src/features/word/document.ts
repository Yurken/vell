import { page, wordNamespace } from './styles'
import { relationships, type Figure } from './package'

export type Manuscript = {
  title: string
  blocks: { text: string; heading: boolean | 'secondary'; citations: { number: number; page?: number }[] }[]
  bibliography: string[]
}

const drawing = 'http://schemas.openxmlformats.org/drawingml/2006'

// All authored content, including DOI and website addresses, is plain text.
// Only our own numeric anchors and generated drawing ids become XML attributes.
function text(value: string) {
  const safe = value
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '\uFFFD')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r\n?|\n/g, '</w:t><w:br/><w:t xml:space="preserve">')
    .replace(/\t/g, '</w:t><w:tab/><w:t xml:space="preserve">')
  return `<w:t xml:space="preserve">${safe}</w:t>`
}

function paragraph(style: string, content: string) {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${content}</w:p>`
}

const run = (value: string) => `<w:r>${text(value)}</w:r>`

function citation(number: number, sourcePage?: number) {
  const label = sourcePage ? `[${number}，第 ${sourcePage} 页]` : `[${number}]`
  return `${run(' ')}<w:hyperlink w:anchor="VellRef${number}">
    <w:r><w:rPr><w:rStyle w:val="SourceNumber"/></w:rPr>${text(label)}</w:r>
  </w:hyperlink>`
}

function reference(entry: string, number: number) {
  return paragraph(
    'Bibliography',
    `<w:bookmarkStart w:id="${number}" w:name="VellRef${number}"/>${run('[' + number + ']')}
     <w:bookmarkEnd w:id="${number}"/><w:r><w:tab/></w:r>${run(entry)}`,
  )
}

function image({ id, width, height }: Figure) {
  const scale = Math.min(
    9525,
    ((page.width - 2 * page.side) * 635) / width,
    ((page.height - 2 * page.vertical) * 635 * 0.48) / height,
  )
  const size = `cx="${Math.round(width * scale)}" cy="${Math.round(height * scale)}"`
  return paragraph(
    'Figure',
    `<w:r><w:drawing>
    <wp:inline distT="0" distB="0" distL="0" distR="0">
      <wp:extent ${size}/>
      <wp:docPr id="${id}" name="插图 ${id}"/>
      <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
      <a:graphic><a:graphicData uri="${drawing}/picture">
        <pic:pic>
          <pic:nvPicPr><pic:cNvPr id="${id}" name="figure${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>
          <pic:blipFill><a:blip r:embed="rImage${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
          <pic:spPr>
            <a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm>
            <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          </pic:spPr>
        </pic:pic>
      </a:graphicData></a:graphic>
    </wp:inline>
  </w:drawing></w:r>`,
  )
}

export function wordDocument(draft: Manuscript, figures: Map<number, Figure>) {
  const body = [paragraph('Title', run(draft.title))]
  for (const [index, block] of draft.blocks.entries()) {
    const figure = figures.get(index)
    if (figure) body.push(image(figure))
    const labels = block.citations.map(({ number, page }) => citation(number, page)).join('')
    const style = block.heading === 'secondary' ? 'Heading2' : block.heading ? 'Heading1' : 'BodyText'
    body.push(paragraph(style, run(block.text) + labels))
  }
  if (draft.bibliography.length) {
    body.push(paragraph('Heading1', run('参考文献')))
    draft.bibliography.forEach((entry, i) => body.push(reference(entry, i + 1)))
  }
  return `<w:document xmlns:w="${wordNamespace}" xmlns:r="${relationships}"
      xmlns:wp="${drawing}/wordprocessingDrawing" xmlns:a="${drawing}/main" xmlns:pic="${drawing}/picture">
    <w:body>
      ${body.join('\n')}
      <w:sectPr>
        <w:footerReference w:type="default" r:id="rFooter"/>
        <w:pgSz w:w="${page.width}" w:h="${page.height}"/>
        <w:pgMar w:top="${page.vertical}" w:right="${page.side}" w:bottom="${page.vertical}" w:left="${page.side}" w:header="708" w:footer="708" w:gutter="0"/>
      </w:sectPr>
    </w:body>
  </w:document>`
}
