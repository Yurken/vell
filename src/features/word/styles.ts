// A4 page measurements in twips. DrawingML uses 635 EMU per twip.
export const page = { width: 11906, height: 16838, side: 1530, vertical: 1440 }
export const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

export const styles = `<w:styles xmlns:w="${wordNamespace}">
  <w:docDefaults>
    <w:rPrDefault><w:rPr>
      <w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>
      <w:sz w:val="24"/><w:szCs w:val="24"/>
      <w:lang w:val="en-US" w:eastAsia="zh-CN"/>
    </w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/><w:qFormat/>
    <w:pPr><w:widowControl/><w:snapToGrid w:val="0"/><w:spacing w:after="100" w:line="360" w:lineRule="auto"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:keepLines/><w:spacing w:after="360" w:line="300" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="40"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="310" w:after="130" w:line="300" w:lineRule="auto"/><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="30"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="25"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="BodyText">
    <w:name w:val="Body Text"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:ind w:firstLine="480" w:firstLineChars="200"/><w:jc w:val="both"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Figure">
    <w:name w:val="Figure"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/>
    <w:pPr><w:keepNext/><w:spacing w:before="160" w:after="140" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>
  </w:style>
  <w:style w:type="character" w:styleId="SourceNumber">
    <w:name w:val="Source Number"/><w:rPr><w:color w:val="334155"/><w:sz w:val="20"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Bibliography">
    <w:name w:val="Bibliography"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:keepLines/><w:tabs><w:tab w:val="left" w:pos="660"/></w:tabs>
      <w:spacing w:after="120" w:line="300" w:lineRule="auto"/><w:ind w:left="660" w:hanging="660"/>
    </w:pPr>
    <w:rPr><w:sz w:val="21"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Footer">
    <w:name w:val="footer"/><w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:color w:val="555555"/><w:sz w:val="20"/></w:rPr>
  </w:style>
</w:styles>`

export const footer = `<w:ftr xmlns:w="${wordNamespace}"><w:p>
  <w:pPr><w:pStyle w:val="Footer"/></w:pPr>
  <w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple>
</w:p></w:ftr>`
