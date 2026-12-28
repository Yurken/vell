// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { strToU8, zipSync, Zip, ZipDeflate } from 'fflate'
import { wordNamespace } from './styles'
import { wordPackage } from './package'
import { wordDocument } from './document'
import { readWord } from './read'

// jsdom's TextEncoder returns Node buffers. fflate expects this realm's Uint8Array.
const utf8 = (value: string) => Uint8Array.from(strToU8(value))
const body = 'word/document.xml'
const doc = (text: string) =>
  '<w:document xmlns:w="' +
  wordNamespace +
  '" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>' +
  text +
  '</w:body></w:document>'
const pack = (xml: string, level: 0 | 6 = 6) => zipSync({ [body]: utf8(xml) }, { level })
const text = (value: string) => '<w:r><w:t xml:space="preserve">' + value + '</w:t></w:r>'
const paragraph = (value: string) => '<w:p>' + text(value) + '</w:p>'
const normal = doc(paragraph('保留正文。'))
afterEach(() => vi.unstubAllGlobals())

describe('可编辑 DOCX 正文', () => {
  it('Vell 导出的标题、章节、可见引文、书目与换行能作为文字往返', () => {
    const content = wordDocument(
      {
        title: '甲 & 乙',
        blocks: [
          { text: '方法', heading: true, citations: [] },
          {
            text: '  样本 < 7\t项\n复核。',
            heading: false,
            citations: [
              { number: 1, page: 12 },
              { number: 1, page: 15 },
            ],
          },
        ],
        bibliography: ['林. 研究记录. 2026.'],
      },
      new Map(),
    )
    const read = readWord(wordPackage(content, new Map()))
    expect(read.title).toBe('甲 & 乙')
    expect(read.blocks).toEqual([
      { text: '方法', section: true },
      { text: '  样本 < 7\t项\n复核。 [1，第 12 页] [1，第 15 页]' },
      { text: '参考文献', section: true },
      { text: '[1]\t林. 研究记录. 2026.' },
    ])
    expect(read.warnings.join('')).toContain('引用关联')
  })
  it('支持严格命名空间、非固定前缀、中文标题、outlineLvl 和保留空格的分段', () => {
    const xml = doc(
      '<w:p/><w:p><w:pPr><w:pStyle w:val="标题 2"/></w:pPr>' +
        text('结果') +
        '</w:p>' +
        '<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr>' +
        text('讨论') +
        '</w:p>' +
        '<w:p>' +
        text('甲 ') +
        text(' 乙') +
        '<w:r><w:cr/><w:t>丙</w:t></w:r></w:p>',
    )
      .replace(wordNamespace, 'http://purl.oclc.org/ooxml/wordprocessingml/main')
      .replace('xmlns:w=', 'xmlns:doc=')
      .replaceAll('w:', 'doc:')
    const bytes = pack(xml, 0)
    const padded = new Uint8Array(bytes.length + 12)
    padded.set(bytes, 7)
    const output = readWord(padded.subarray(7, 7 + bytes.length))
    expect(output.title).toBeUndefined()
    expect(output.blocks).toEqual([
      { text: '结果', section: true },
      { text: '讨论', section: true },
      { text: '甲  乙\n丙' },
    ])
  })
  it('只读取当前可见文字，忽略删除、移动前、隐藏、批注、插图、公式与外部目标', () => {
    vi.stubGlobal('fetch', vi.fn())
    const data = doc(
      '<w:p>' +
        '<w:del>' +
        text('隐藏旧文') +
        '</w:del><w:moveFrom>' +
        text('隐藏移动') +
        '</w:moveFrom>' +
        '<w:r><w:rPr><w:vanish/></w:rPr><w:t>隐藏文字</w:t></w:r>' +
        '<w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>甲</w:t></w:r>' +
        '<w:ins>' +
        text('乙') +
        '</w:ins><w:moveTo>' +
        text('丙') +
        '</w:moveTo>' +
        '<w:hyperlink w:anchor="PRIVATE">' +
        text('查看资料') +
        '</w:hyperlink>' +
        '<w:r><w:drawing>' +
        paragraph('隐藏图说') +
        '</w:drawing><w:commentReference/><w:footnoteReference/></w:r>' +
        '<m:oMath><m:t>隐藏公式</m:t></m:oMath></w:p>' +
        '<w:tbl><w:tr><w:tc>' +
        paragraph('表中内容') +
        '</w:tc></w:tr>' +
        '<w:tr><w:trPr><w:del/></w:trPr><w:tc>' +
        paragraph('隐藏行') +
        '</w:tc></w:tr></w:tbl>',
    )
    const read = readWord(
      zipSync({
        [body]: utf8(data),
        'word/comments.xml': utf8('PRIVATE'),
        'word/footnotes.xml': utf8('PRIVATE'),
        'word/vbaProject.bin': utf8('PRIVATE'),
        'word/_rels/document.xml.rels': utf8('<Relationship Target="https://external.invalid/PRIVATE"/>'),
        'word/media/image1.png': new Uint8Array(1024),
      }),
    )
    expect(read.blocks).toEqual([{ text: '甲乙丙查看资料' }, { text: '表中内容' }])
    expect(JSON.stringify(read)).not.toContain('PRIVATE')
    for (const word of ['脚注', '批注', '插图', '公式', '宏', '修订', '表格', '超链接'])
      expect(read.warnings.join('')).toContain(word)
    expect(fetch).not.toHaveBeenCalled()
  })
  it('跨段 Zotero 域只保留显示结果，不将域代码或引用元数据写入正文', () => {
    const data = doc(
      '<w:p><w:r><w:fldChar w:fldCharType="begin"/><w:instrText>ADDIN ZOTERO_BIBL PRIVATE</w:instrText></w:r>' +
        text('PRIVATE') +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
        text('[1] Author A.') +
        '</w:p>' +
        '<w:p>' +
        text('[2] Author B.') +
        '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>' +
        '<w:sdt><w:sdtPr>' +
        paragraph('PRIVATE') +
        '</w:sdtPr><w:sdtContent><w:p><w:fldSimple w:instr="PRIVATE">' +
        text('(Lin, 2026)') +
        '</w:fldSimple></w:p></w:sdtContent></w:sdt>',
    )
    const read = readWord(pack(data))
    expect(read.blocks.map((b) => b.text)).toEqual(['[1] Author A.', '[2] Author B.', '(Lin, 2026)'])
    expect(read.warnings.join('')).toContain('Zotero')
    expect(JSON.stringify(read)).not.toContain('PRIVATE')
  })
})

describe('只在限额内展开正文', () => {
  it('支持带数据描述符的压缩条目和分块 UTF-8 正文', () => {
    const raw = Array.from({ length: 3000 }, (_, i) => '材料 ' + i + ' β').join(' ')
    const chunks: Uint8Array[] = []
    const stream = new Zip((error, chunk) => {
      if (error) throw error
      chunks.push(chunk)
    })
    const file = new ZipDeflate(body)
    stream.add(file)
    file.push(utf8(doc(paragraph(raw))), true)
    stream.end()
    const data = Uint8Array.from(chunks.flatMap((c) => Array.from(c)))
    expect(readWord(data).blocks[0].text).toBe(raw)
  })
  it('识别 UTF-16LE 的正文，不依赖样式文件和页眉', () => {
    const xml = '\uFEFF<?xml version="1.0" encoding="UTF-16"?>' + normal
    const bytes = new Uint8Array(xml.length * 2)
    const view = new DataView(bytes.buffer)
    for (let i = 0; i < xml.length; i++) view.setUint16(i * 2, xml.charCodeAt(i), true)
    expect(readWord(zipSync({ [body]: bytes })).blocks).toEqual([{ text: '保留正文。' }])
  })
  it('拒绝正文文件名、大小或校验值在两个文件头不一致的包', () => {
    for (const offset of [14, 18, 22, 30]) {
      const bytes = pack(normal)
      bytes[offset] ^= 1
      expect(() => readWord(bytes)).toThrow('DOCX')
    }
  })
  it('拒绝 DTD、外部处理指令、错误命名空间和无可编辑正文的文档', () => {
    expect(() => readWord(pack('<!DOCTYPE a [<!ENTITY name "private">]>' + normal))).toThrow('XML')
    expect(() => readWord(pack('<?xml-stylesheet href="https://external.invalid/style"?>' + normal))).toThrow(
      'XML',
    )
    expect(() => readWord(pack(normal.replace(wordNamespace, 'urn:unknown')))).toThrow('格式')
    expect(() => readWord(pack(normal.slice(0, -3)))).toThrow()
    expect(() => readWord(pack(doc('<w:p><w:r><w:drawing/></w:r></w:p>')))).toThrow('可编辑')
    expect(() => readWord(zipSync({ 'word/header.xml': utf8(normal) }))).toThrow('正文')
  })
  it('拒绝损坏或截断的包、不可信的文件项数及超过 32 MiB 的文件', () => {
    const damaged = pack(normal, 0)
    damaged[30 + body.length + 4] ^= 1
    expect(() => readWord(damaged)).toThrow()
    expect(() => readWord(damaged.subarray(0, -2))).toThrow()
    const parts = pack(normal)
    const view = new DataView(parts.buffer, parts.byteOffset, parts.length)
    view.setUint16(parts.length - 22 + 8, 2049, true)
    view.setUint16(parts.length - 22 + 10, 2049, true)
    expect(() => readWord(parts)).toThrow('2,048')
    expect(() => readWord(new Uint8Array(32 * 1024 * 1024 + 1))).toThrow('32 MiB')
  })
  it('正文声明尺寸过大或实际解压超限都在解析 XML 前停止', () => {
    const data = pack(doc(paragraph('x'.repeat(4 * 1024 * 1024))))
    expect(() => readWord(data)).toThrow('4 MiB')
    const view = new DataView(data.buffer, data.byteOffset, data.length)
    const central = view.getUint32(data.length - 22 + 16, true)
    view.setUint32(central + 24, 100, true)
    view.setUint32(22, 100, true)
    expect(() => readWord(data)).toThrow('4 MiB')
  })
})
