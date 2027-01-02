export function textPaper(name: string, pages: string[][]) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' +
      pages.map((_, i) => 4 + i * 2 + ' 0 R').join(' ') +
      '] /Count ' +
      pages.length +
      ' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const lines of pages) {
    const text =
      'BT /F1 14 Tf 20 370 Td ' + lines.map((line) => '(' + line + ') Tj').join(' 0 -30 Td ') + ' ET\n'
    objects.push(
      '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /MediaBox [0 0 390 410] /Contents ' +
        (objects.length + 2) +
        ' 0 R >>',
      '<< /Length ' + text.length + ' >>\nstream\n' + text + 'endstream',
    )
  }
  let pdf = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, body] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += i + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 ' +
    offsets.length +
    '\n' +
    offsets.join('\n') +
    '\ntrailer\n<< /Size ' +
    offsets.length +
    ' /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}
