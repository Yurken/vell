import { draftFigures } from '../writing/figures'
import type { Draft, Project } from '../../shared/model'
import { outline } from './outline'
export { outline } from './outline'

export async function slidePackage(project: Project, draftId = project.draftId) {
  const draft = project.drafts.find((d) => d.id === draftId)
  if (!draft) throw Error('文稿已移除，请重新选择。')
  const name = draft.title
  return { name, data: await slides(project, draft) }
}

export async function slides(p: Project, d: Draft) {
  // Resolve the selected draft, including its pinned references, before any I/O.
  const { name } = p
  const { title } = d
  const pages = outline(p, d)
  if (!pages.length) throw Error('当前文稿没有可导出的正文。')
  const figures = await draftFigures({ blocks: d.blocks })
  const { default: Pptx } = await import('pptxgenjs')
  const ppt = new Pptx()
  ppt.layout = 'LAYOUT_WIDE'
  ppt.title = title
  ppt.author = 'Vell'
  ppt.theme = { headFontFace: 'Microsoft YaHei', bodyFontFace: 'Microsoft YaHei' }
  const cover = ppt.addSlide()
  cover.background = { color: '152334' }
  cover.addText(name, { x: 0.9, y: 0.85, w: 11.4, h: 0.55, color: 'BBD6ED', fontSize: 16, fit: 'shrink' })
  cover.addText(title, {
    x: 0.84,
    y: 2.05,
    w: 11.4,
    h: 3.1,
    fontSize: 40,
    bold: true,
    color: 'FFFFFF',
    fit: 'shrink',
  })
  for (const [index, page] of pages.entries()) {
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
    if (page.figureIndex !== undefined) {
      const fig = figures.get(page.figureIndex)
      if (!fig) throw Error('第 ' + (page.figureIndex + 1) + ' 段插图未能生成，请检查原件。')
      const scale = Math.min(6.2 / fig.width, 4.28 / fig.height)
      const w = fig.width * scale,
        h = fig.height * scale
      slide.addImage({ data: fig.data, x: 6.27 + (6.2 - w) / 2, y: 1.78 + (4.28 - h) / 2, w, h })
    }
    slide.addText(page.lines.join('\n\n'), {
      x: 0.78,
      y: 1.78,
      w: page.figureIndex !== undefined ? 5.15 : 11.6,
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
