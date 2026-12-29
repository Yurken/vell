// A synthetic one-page blank paper, independent of the checkout and any user's documents.
export function blankPaper(tag = '') {
  let raw = '%PDF-1.7\n' + (tag ? '% ' + tag + '\n' : '')
  const offsets: number[] = []
  for (const body of [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << >> >>',
  ]) {
    offsets.push(raw.length)
    raw += offsets.length + ' 0 obj\n' + body + '\nendobj\n'
  }
  const start = raw.length
  raw += 'xref\n0 4\n0000000000 65535 f \n'
  for (const n of offsets) raw += String(n).padStart(10, '0') + ' 00000 n \n'
  return Buffer.from(raw + 'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF')
}
