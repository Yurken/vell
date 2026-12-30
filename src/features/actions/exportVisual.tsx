import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { saveText } from '../../shared/files'
import type { Project } from '../../shared/model'
import type { Args } from '../mcp/access'
import { exportMindMarkdown } from '../mindmap/export'
import { DiagramSvg } from '../plots/DiagramSvg'
import { Figure } from '../plots/Figure'
import { parsePlotTable } from '../plots/data'
import { plotPng, plotSvg } from '../plots/output'
import { analyse } from '../plots/science'
import { savePackage } from '../tools/packages'
import { safeName } from '../tools/shared'

// Render the stored model with the same components as the editor. No navigation,
// changes to the selected figure, or model-supplied SVG / HTML are involved.
export async function exportVisual(p: Project, args: Args, guard: () => void) {
  const { format, plotId, mindMapId } = args
  if (format === 'markdown') {
    const map = p.mindMaps?.find((item) => item.id === mindMapId)
    if (!map || plotId) throw Error('请指定需要导出的导图。')
    const text = exportMindMarkdown(map)
    guard()
    return saveText(safeName(map.nodes[0].topic) + '.md', text, 'text/markdown')
  }
  const plot = p.plots?.find((item) => item.id === plotId)
  if (!plot || mindMapId) throw Error('请指定需要导出的绘图。')
  const figure =
    plot.kind === 'diagram' ? (
      <DiagramSvg diagram={plot} />
    ) : (
      <Figure plot={plot} data={analyse(plot, parsePlotTable(plot.text))} />
    )
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    flushSync(() => root.render(figure))
    const svg = host.querySelector('svg')
    if (!svg) throw Error('无法生成图形。')
    const name = safeName(plot.name)
    if (format === 'svg') {
      const xml = plotSvg(svg, plot.width)
      guard()
      return saveText(name + '.svg', xml, 'image/svg+xml')
    }
    if (format === 'png_canvas' && plot.kind !== 'diagram') throw Error('按画布尺寸导出仅适用于示意图。')
    const bytes = await plotPng(svg, plot.width, format === 'png_canvas' ? 'canvas' : 300)
    guard()
    return savePackage('png', bytes, name)
  } finally {
    root.unmount()
  }
}
