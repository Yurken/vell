import { strToU8, zipSync, type Zippable } from 'fflate'
import { footer, styles } from './styles'
import { wordPixels } from '../tools/scaleFigure'

export type Figure = { id: number; width: number; height: number; bytes: Uint8Array }
type Crop = { width: number; height: number; data: string }

// Only re-rendered PNGs (PDF crops or experiment images) belong in a document.
// Never accept linked images or derive ZIP entries from document/file names.
export function embeddedFigure(id: number, { width, height, data }: Crop): Figure {
  const invalid = () => Error('插图无法嵌入，请检查原件。')
  const prefix = 'data:image/png;base64,'
  if (!data.startsWith(prefix) || width < 1 || height < 1 || width * height > wordPixels) throw invalid()
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(data.slice(prefix.length)), (ch) => ch.charCodeAt(0))
  } catch {
    throw invalid()
  }
  const png = new DataView(bytes.buffer)
  if (
    png.byteLength < 57 ||
    png.getUint32(0) !== 0x89504e47 ||
    png.getUint32(4) !== 0x0d0a1a0a ||
    png.getUint32(8) !== 13 ||
    png.getUint32(12) !== 0x49484452 ||
    png.getUint32(16) !== width ||
    png.getUint32(20) !== height ||
    png.getUint32(bytes.length - 8) !== 0x49454e44 ||
    png.getUint32(bytes.length - 4) !== 0xae426082
  )
    throw invalid()
  return { id, width, height, bytes }
}

function xml(body: string) {
  const bytes = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body)
  // fflate checks instanceof when deciding whether a ZIP entry is a directory.
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
const schema = 'http://schemas.openxmlformats.org'
export const relationships = schema + '/officeDocument/2006/relationships'

function links(body: string) {
  return xml(`<Relationships xmlns="${schema}/package/2006/relationships">${body}</Relationships>`)
}

const wordType = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
function contentTypes(images: boolean) {
  return xml(`<Types xmlns="${schema}/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    ${images ? '<Default Extension="png" ContentType="image/png"/>' : ''}
    <Override PartName="/word/document.xml" ContentType="${wordType}.document.main+xml"/>
    <Override PartName="/word/styles.xml" ContentType="${wordType}.styles+xml"/>
    <Override PartName="/word/footer1.xml" ContentType="${wordType}.footer+xml"/>
  </Types>`)
}

export function wordPackage(body: string, figures: Map<number, Figure>) {
  const parts: Zippable = {
    '[Content_Types].xml': contentTypes(figures.size > 0),
    '_rels/.rels': links(
      `<Relationship Id="rDocument" Type="${relationships}/officeDocument" Target="word/document.xml"/>`,
    ),
    'word/document.xml': xml(body),
    'word/styles.xml': xml(styles),
    'word/footer1.xml': xml(footer),
  }
  let rels = `<Relationship Id="rStyles" Type="${relationships}/styles" Target="styles.xml"/>
    <Relationship Id="rFooter" Type="${relationships}/footer" Target="footer1.xml"/>`
  for (const { id, bytes } of figures.values()) {
    const path = `media/figure${id}.png`
    rels += `<Relationship Id="rImage${id}" Type="${relationships}/image" Target="${path}"/>`
    parts['word/' + path] = [bytes, { level: 0 }]
  }
  parts['word/_rels/document.xml.rels'] = links(rels)
  // Keep machine/account metadata and the user's local clock out of the archive.
  return zipSync(parts, { level: 4, mtime: new Date(2000, 0, 1) })
}
