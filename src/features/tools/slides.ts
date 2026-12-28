import { webDescription } from '../web/address'
import { figureFor } from '../writing/figures'
import type { Draft, Project, Source } from '../../shared/model'
export function outline(p: Project, d: Draft) {
  const pages: { heading: string; lines: string[]; refs: string[]; figure?: Source }[] = []
  let heading = d.title
  for (const b of d.blocks) {
    if (!b.text.trim()) continue
    if (b.section) {
      heading = b.text
      continue
    }
    const chars = Array.from(b.text)
    for (let i = 0; i < chars.length; i += 160) {
      const line = chars.slice(i, i + 160).join('')
      let last = pages.at(-1)
      if (
        !last ||
        last.figure ||
        b.figure ||
        last.heading !== heading ||
        last.lines.length >= 3 ||
        last.lines.join('').length + line.length > 205
      ) {
        last = { heading, lines: [], refs: [], figure: b.figure && i === 0 ? b.source : undefined }
        pages.push(last)
      }
      last.lines.push(line)
      const ref =
        b.source &&
        (d.frozenPapers?.find((f) => f.id === b.source?.paperId) ??
          p.papers.find((f) => f.id === b.source?.paperId))
      const run =
        b.runId && (d.frozenRuns?.find((r) => r.id === b.runId) ?? p.runs.find((r) => r.id === b.runId))
      const name = b.web
        ? webDescription(b.web)
        : ref
          ? ref.title + ' · 第 ' + b.source!.page + ' 页'
          : run
            ? '实验 · ' + run.name
            : ''
      if (name && !last.refs.includes(name)) last.refs.push(name)
      for (const id of b.runIds ?? []) {
        const r = d.frozenRuns?.find((item) => item.id === id) ?? p.runs.find((item) => item.id === id)
        if (r && !last.refs.includes('实验 · ' + r.name)) last.refs.push('实验 · ' + r.name)
      }
    }
  }
  return pages
}
export async function slides(p: Project, d: Draft) {
  const { default: Pptx } = await import('pptxgenjs')
  const ppt = new Pptx()
  ppt.layout = 'LAYOUT_WIDE'
  ppt.title = d.title
  ppt.author = 'Vell'
  ppt.theme = { headFontFace: 'Microsoft YaHei', bodyFontFace: 'Microsoft YaHei' }
  const cover = ppt.addSlide()
  cover.background = { color: '152334' }
  cover.addText(p.name, { x: 0.9, y: 0.85, w: 11.4, h: 0.55, color: 'BBD6ED', fontSize: 16, fit: 'shrink' })
  cover.addText(d.title, {
    x: 0.84,
    y: 2.05,
    w: 11.4,
    h: 3.1,
    fontSize: 40,
    bold: true,
    color: 'FFFFFF',
    fit: 'shrink',
  })
  for (const [index, page] of outline(p, d).entries()) {
    const slide = ppt.addSlide()
    slide.addText(page.heading, {
      x: 0.75,
      y: 0.44,
      w: 11.25,
      h: 1.1,
      fontSize: 27,
      color: '152334',
      bold: true,
      fit: 'shrink',
    })
    slide.addText(String(index + 1).padStart(2, '0'), {
      x: 11.9,
      y: 0.52,
      w: 0.7,
      h: 0.6,
      fontSize: 13,
      color: '3862BA',
      align: 'right',
    })
    if (page.figure?.rect) {
      const fig = await figureFor(page.figure)
      const scale = Math.min(6.2 / fig.width, 4.28 / fig.height)
      const w = fig.width * scale,
        h = fig.height * scale
      slide.addImage({ data: fig.data, x: 6.27 + (6.2 - w) / 2, y: 1.78 + (4.28 - h) / 2, w, h })
    }
    slide.addText(page.lines.join('\n\n'), {
      x: 0.78,
      y: 1.78,
      w: page.figure ? 5.15 : 11.6,
      h: 4.28,
      valign: 'top',
      fontSize: 20,
      color: '24364B',
      fit: 'shrink',
      paraSpaceAfter: 6,
    })
    if (page.refs.length)
      slide.addText(page.refs.join('\n'), {
        x: 0.78,
        y: 6.32,
        w: 11.6,
        h: 0.83,
        fontSize: 11,
        color: '455C74',
        fit: 'shrink',
      })
  }
  return new Uint8Array((await ppt.write({ outputType: 'arraybuffer' })) as ArrayBuffer)
}
