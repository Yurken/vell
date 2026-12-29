import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { importOne, verifyOriginal } from './usePapers'

const { invoke, isTauri, storePdf, readPdf } = vi.hoisted(() => ({
  invoke: vi.fn(),
  isTauri: vi.fn(() => false),
  storePdf: vi.fn(),
  readPdf: vi.fn(),
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri }))
vi.mock('./storage', () => ({ database: { storePdf, readPdf } }))
afterEach(() => vi.resetAllMocks())

const pdf = '%PDF-1.7\nstartxref\n45\n%%EOF\n'
const other = pdf.replace('1.7', '1.6')
const digest = (data: string) => createHash('sha256').update(data).digest('hex')
const id = digest(pdf)
const bytes = new TextEncoder().encode(pdf)
const size = bytes.length

it('只在原件完全一致后保存，允许改名，普通导入仍接受另一份 PDF', async () => {
  const wrong = new File([other], '原件.pdf')
  expect(wrong.size).toBe(size)
  await expect(importOne(wrong, id)).rejects.toThrow('校验失败')
  await expect(importOne(new File(['partial'], '原件.pdf'), digest('partial'))).rejects.toThrow('有效的 PDF')
  expect(storePdf).not.toHaveBeenCalled()
  await expect(importOne(new File([pdf], '改名.PDF'), id)).resolves.toEqual({ id, name: '改名.PDF', size })
  expect(storePdf).toHaveBeenCalledExactlyOnceWith(id, bytes)
  await expect(importOne(wrong)).resolves.toMatchObject({ id: digest(other), size })
  expect(storePdf).toHaveBeenCalledTimes(2)
})

it('异常文件名和不合法的标识均不得写入或访问存储', async () => {
  for (const name of ['../原件.pdf', 'C:\\原件.pdf', 'a\nb.pdf', '原件.pdf.txt']) {
    await expect(importOne(new File([pdf], name), id)).rejects.toThrow('重新选择')
  }
  const file = new File([pdf], '文献.pdf')
  const read = vi.spyOn(file, 'arrayBuffer')
  for (const invalid of ['', '../', id.toUpperCase(), id.slice(1), id + '\n']) {
    await expect(importOne(file, invalid)).rejects.toThrow('标识无效')
    await expect(importOne('/test/file.pdf', invalid)).rejects.toThrow('标识无效')
    await expect(verifyOriginal(invalid, size)).rejects.toThrow('标识无效')
  }
  for (const invalid of [0, Number.NaN, -1, 1.5, 128 * 1024 ** 2 + 1])
    await expect(verifyOriginal(id, invalid)).rejects.toThrow()
  expect(read).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
  expect(readPdf).not.toHaveBeenCalled()
  expect(storePdf).not.toHaveBeenCalled()
})

it('复用本机文件时读取当前字节，核对完整性和长度，不回写任何内容', async () => {
  const view = new TextEncoder().encode('x' + pdf + 'x').subarray(1, -1)
  readPdf.mockResolvedValue(view)
  await expect(verifyOriginal(id, size)).resolves.toBeUndefined()
  expect(readPdf).toHaveBeenCalledWith(id)
  await expect(verifyOriginal(id, size + 1)).rejects.toThrow('校验失败')
  readPdf.mockResolvedValue(new TextEncoder().encode(other))
  await expect(verifyOriginal(id, size)).rejects.toThrow('校验失败')
  readPdf.mockResolvedValue(new Uint8Array(size))
  await expect(verifyOriginal(digest('\0'.repeat(size)), size)).rejects.toThrow('有效的 PDF')
  readPdf.mockRejectedValue(Error('原件缺失'))
  await expect(verifyOriginal(id, size)).rejects.toThrow('原件缺失')
  expect(storePdf).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
})

it('桌面只向原生导入传入目标标识，核验不会传输 PDF 或退回普通导入', async () => {
  isTauri.mockReturnValue(true)
  const path = 'C:\\研究\\论文.pdf'
  invoke.mockResolvedValueOnce({ id, size, name: '论文.pdf' })
  await expect(importOne(path, id)).resolves.toMatchObject({ id, size })
  expect(invoke).toHaveBeenCalledWith('import_pdf', { path, expectedId: id })
  await verifyOriginal(id, size)
  expect(invoke).toHaveBeenCalledWith('verify_pdf', { id, size })
  invoke.mockRejectedValueOnce('请重新选择或拖入 PDF。')
  await expect(importOne(path, id)).rejects.toBe('请重新选择或拖入 PDF。')
  invoke.mockResolvedValueOnce({ id: digest(other), size })
  await expect(importOne(path, id)).rejects.toThrow('校验失败')
  expect(invoke).toHaveBeenCalledTimes(4)
  expect(storePdf).not.toHaveBeenCalled()
  expect(readPdf).not.toHaveBeenCalled()
  invoke.mockResolvedValueOnce({ id: digest(other), size })
  await importOne(path)
  expect(invoke).toHaveBeenLastCalledWith('import_pdf', { path })
})
