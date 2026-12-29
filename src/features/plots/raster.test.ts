// @vitest-environment jsdom
import { crc32, deflateSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import { readRaster, validRaster } from './raster'

const prefix = 'data:image/png;base64,'
function png(w: number, h: number, padding = 0) {
  function chunk(tag: string, data: Buffer) {
    const result = Buffer.alloc(data.length + 12)
    result.writeUInt32BE(data.length)
    result.write(tag, 4)
    data.copy(result, 8)
    result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
    return result
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w)
  header.writeUInt32BE(h, 4)
  header[8] = 8
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    ...(padding ? [chunk('vpAg', Buffer.alloc(padding))] : []),
    chunk('IDAT', deflateSync(Buffer.alloc((1 + w) * h))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function file(input: Buffer, type = 'image/png') {
  const bytes = new Uint8Array(input)
  return Object.assign(new File([bytes], 'image', { type }), { arrayBuffer: async () => bytes.buffer })
}

function renderer(width: number, height: number, retry = false) {
  const close = vi.fn()
  const decode = vi.fn().mockResolvedValue({ width, height, close })
  vi.stubGlobal('createImageBitmap', decode)
  const draw = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: draw,
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done,
  ) {
    const bytes =
      retry && draw.mock.calls.length === 1
        ? new Uint8Array(2 * 1024 ** 2)
        : new Uint8Array(png(this.width, this.height))
    done(new Blob([bytes], { type: 'image/png' }))
  })
  return { decode, close, draw }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('仅接受规范编码的有界单帧 PNG，校验每块 CRC、最大边长与解码后字节数', () => {
  const url = (data: Buffer) => prefix + data.toString('base64')
  const valid = png(1200, 1)
  expect(validRaster(url(valid))).toBe(true)
  const maxPad = 1024 ** 2 - valid.length - 12
  expect(validRaster(url(png(1200, 1, maxPad)))).toBe(true)
  const damaged = Buffer.from(valid)
  damaged[29] ^= 1
  for (const input of [
    undefined,
    {},
    'https://example.invalid/',
    'file:///private.png',
    'data:image/svg+xml;base64,PHN2Zy8+',
    prefix + 'PHN2Zy8+',
    url(valid) + '\n   ',
    url(damaged),
    url(valid.subarray(0, -1)),
    url(png(1, 1201)),
    url(png(1200, 1, maxPad + 1)),
  ])
    expect(validRaster(input)).toBe(false)
})

it('按等比缩至 1200，超出 1 MiB 后重新采样原图，返回实际尺寸', async () => {
  const { draw, close } = renderer(2400, 1200, true)
  const { src, w, h } = await readRaster(file(png(2400, 1200)))
  expect(draw).toHaveBeenNthCalledWith(1, expect.anything(), 0, 0, 1200, 600)
  expect(draw).toHaveBeenNthCalledWith(2, draw.mock.calls[0][0], 0, 0, w, h)
  expect(w).toBeLessThan(1200)
  expect(h).toBe(Math.round(w / 2))
  expect(src).toBe(prefix + png(w, h).toString('base64'))
  expect(close).toHaveBeenCalledOnce()
})

it('核对原始字节与 MIME 后才解码，JPEG 重新绘制为 PNG', async () => {
  const { decode } = renderer(44, 33)
  const image = png(44, 33)
  await expect(readRaster(file(image, 'image/jpeg'))).rejects.toThrow('PNG')
  await expect(readRaster(file(png(8193, 1)))).rejects.toThrow('像素')
  await expect(readRaster(file(Buffer.from('<svg/>')))).rejects.toThrow()
  await expect(readRaster({ size: 16 * 1024 ** 2 + 1 } as File)).rejects.toThrow('16 MiB')
  expect(decode).not.toHaveBeenCalled()
  // JPEG dimensions are parsed before the browser takes over full decoding.
  const header = Buffer.from([255, 216, 255, 192, 0, 8, 8, 0, 33, 0, 44, 3])
  const raster = await readRaster(file(header, 'image/jpeg'))
  expect(decode.mock.calls[0][0].type).toBe('image/jpeg')
  expect(raster).toEqual({ src: prefix + image.toString('base64'), w: 44, h: 33 })
  decode.mockRejectedValueOnce(Error('decode failed'))
  await expect(readRaster(file(header, 'image/jpeg'))).rejects.toThrow('JPEG')
})
