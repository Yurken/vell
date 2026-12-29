export const valueOf = (value: unknown) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
export const cleanDoi = (value: string) =>
  value.replace(/^(?:doi\s*:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '').trim()
export const yearOf = (value: string) => value.match(/(?:1[5-9]|20|21)\d{2}/)?.[0] ?? ''

export function plainText(value: unknown) {
  return valueOf(value)
    .replace(/<[^<>]*>/g, ' ')
    .replace(
      /&(amp|lt|gt|quot|apos);/g,
      (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name] ?? '',
    )
    .replace(/\s+/g, ' ')
    .trim()
}
