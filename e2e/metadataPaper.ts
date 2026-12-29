export const doi = '10.1234/sample-v1'
export function metadataPaper(name: string, revision: string) {
  const stream =
    'BT /F1 16 Tf 20 370 Td (Anchored evidence ' + revision + ') Tj 0 -30 Td (DOI: ' + doi + ') Tj ET\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /MediaBox [0 0 350 410] /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Title (Offline article) /Author (Grace Lee) /Journal (Journal of Examples) /Year (2023) >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, body] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += i + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 7\n' +
    offsets.join('\n') +
    '\ntrailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}
