import type { Page } from '@playwright/test'

// A second layout with no dependence on a particular paper or local file.
export async function diagramReference(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 320, 180)
    ctx.lineWidth = 2
    ctx.font = '18px sans-serif'
    for (const x of [30, 190]) {
      ctx.fillStyle = x === 30 ? '#ffe2bb' : '#c2e8f7'
      ctx.fillRect(x, 60, 100, 60)
      ctx.strokeRect(x, 60, 100, 60)
      ctx.fillStyle = 'black'
      ctx.fillText(x === 30 ? 'Input' : 'Output', x + 20, 96)
    }
    ctx.stroke(new Path2D('M130 90H190 M180 86L190 90L180 94'))
    return canvas.toDataURL().split(',')[1]
  })
  return { name: 'reference.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}
