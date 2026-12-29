import type { MindMap } from '../../shared/model'
import { downloadPackage } from '../tools/packages'
import { contentMarkdown, validPicture } from './content'
import { orderedMindNodes } from './maps'
import type { Canvas } from './tree'

export async function exportMindPng(mind: Canvas): Promise<void> {
  const { exportImageBlob } = await import('@mind-elixir/export-mindmap')
  if (!mind.nodes) throw new Error('思维导图已关闭')
  const { offsetWidth: width, offsetHeight: height } = mind.nodes
  if (!width || !height) throw new Error('思维导图尚未显示')
  const title = mind.nodeData.topic
  const { backgroundImage, backgroundSize } = getComputedStyle(mind.container)
  // Stay inside the native PNG limits (8192 px per side, 16 MP) after rounding.
  const scale = Math.min(
    window.devicePixelRatio,
    8192 / width,
    8192 / height,
    Math.sqrt(15_990_000 / (width * height)),
  )
  const blob = await exportImageBlob(mind, 'png', {
    watermarkEnabled: false,
    scale,
    skipProperties: ['outline'],
    // The exporter fetches image URLs. Allow only locally validated inline PNGs.
    filter: (element) =>
      element.localName !== 'img' ||
      (element.classList.contains('mm-node-picture') && validPicture(element.getAttribute('src'))),
    // The plugin captures the visible node tree and paints --bgcolor on its host.
    // Copy only the editor's gradient patterns, leaving that fill and clone offsets intact.
    onHost(host) {
      if (!/^(?:repeating-)?(?:linear|radial)-gradient\(/.test(backgroundImage)) return
      if (/(?:url|image-set)\(/i.test(backgroundImage)) return
      host.style.backgroundImage = backgroundImage
      host.style.backgroundSize = backgroundSize
    },
  })
  await downloadPackage('png', new Uint8Array(await blob.arrayBuffer()), title)
}

function literalLine(line: string) {
  return (
    line
      .trim()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\\|*_[\]~#\x60]/g, '\\$&')
      .replace(/^[=+-]/, '\\$&')
      .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2') || '&#160;'
  )
}

export function exportMindMarkdown(map: MindMap): string {
  const lines: string[] = []
  const titles = new Map(map.nodes.map((n) => [n.id, n.topic]))
  for (const { node, depth } of orderedMindNodes(map)) {
    const text = node.topic.split(/\r\n?|\n/).map(literalLine)
    if (!depth) {
      // A Setext heading can span multiple lines without raw HTML.
      lines.push(text.length === 1 ? '# ' + text[0] : text.join('  \n') + '\n===', '')
    } else {
      const indent = '  '.repeat(depth - 1)
      lines.push(indent + '- ' + text.join('  \n' + indent + '  '))
    }
    const details = node.content ? contentMarkdown(node.content) : []
    if (node.branch?.summary) details.push('概要 · ' + node.branch.summary)
    for (const tie of node.branch?.ties ?? []) {
      const title = titles.get(tie.target)
      if (title) details.push((tie.label || '关联') + ' → ' + title)
    }
    for (const line of details)
      lines.push('  '.repeat(depth) + '- ' + literalLine(line.replace(/[\r\n]+/g, ' ')))
  }
  return lines.join('\n') + '\n'
}
