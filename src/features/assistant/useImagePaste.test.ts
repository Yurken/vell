import { expect, it, vi } from 'vitest'
import { clipboardImages, imageBytes, maxChatBytes, totalImageBytes } from './useImagePaste'
import { renderRaster } from '../attachments/renderRaster'

it('剪贴板只提供 items 时也可取图，有 files 时不重复读取，也不拦截文字', () => {
  const file = new File(['a'], 'image')
  const getAsFile = vi.fn(() => file)
  const item = { kind: 'file', type: 'image/png', getAsFile }
  const png = new File(['b'], '截图.PNG')
  const text = new File(['c'], '说明.txt', { type: 'text/plain' })
  const files = (files: File[], items: object[]) =>
    clipboardImages({ files, items } as unknown as DataTransfer)
  expect(files([text, png], [item])).toEqual([png])
  expect(getAsFile).not.toHaveBeenCalled()
  expect(files([], [item])).toEqual([file])
  expect(files([text], [{ kind: 'string', type: 'text/plain' }])).toEqual([])
})

it('在解码前拒绝动图和像素数超限的 WebP', async () => {
  const data = new Uint8Array(30)
  data.set(new TextEncoder().encode('RIFF....WEBPVP8X'))
  const read = () =>
    renderRaster(new File([data], 'a.webp', { type: 'image/webp' }), {
      edgeLimit: 2048,
      byteLimit: maxChatBytes,
      allowWebp: true,
    })
  data[20] = 2
  await expect(read()).rejects.toThrow('动图')
  data[20] = 0
  data[29] = 1
  await expect(read()).rejects.toThrow('像素')
})

it('按处理后的 PNG 大小计算，包含已有草稿，不计 Base64 增量与填充', () => {
  for (const length of [1, 2, 3, 1024, 4098]) {
    expect(imageBytes('data:image/png;base64,' + Buffer.alloc(length).toString('base64'))).toBe(length)
  }
  const image = { id: 'id', label: '图', image: 'data:image/png;base64,YQ==', imageTokens: 64 }
  expect(totalImageBytes([{ label: '已选', bytes: maxChatBytes - 10 }, ...Array(10).fill(image)])).toBe(
    maxChatBytes,
  )
})
