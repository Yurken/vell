// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Prepare } from '../../shared/model'
import { OcrPanel } from './OcrPanel'
import { recognize, type Input } from './ocr'

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }))
vi.mock('./ocr', async (load) => ({ ...(await load<typeof import('./ocr')>()), recognize: vi.fn() }))
const run = vi.mocked(recognize)
const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  vi.unstubAllGlobals()
  run.mockReset()
})
const file = () => new File(['image'], 'same.png', { type: 'image/png' })

async function fixture(image: Input) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  roots.push(root)
  const append = vi.fn()
  const close = vi.fn()
  const prepare = vi.fn<Prepare>()
  const onResult = vi.fn()
  const onPending = vi.fn()
  const render = (next: Input) =>
    act(async () =>
      root.render(
        <OcrPanel image={next} action="追加" {...{ onPending, onResult, prepare, close, append }} />,
      ),
    )
  await render(image)
  async function click(label: string, count = 1) {
    const button = [...host.querySelectorAll('button')].find((item) => item.textContent === label)
    expect(button, label).toBeTruthy()
    await act(async () => {
      for (let i = 0; i < count; i++) button!.click()
    })
  }
  return { render, click, prepare, append, close, host, onResult, onPending }
}

it('更换同名图片撤销旧任务，迟到结果不会覆盖新识别，重复点击只追加一次', async () => {
  let finish!: (s: string) => void
  run
    .mockReturnValueOnce(
      new Promise((r) => {
        finish = r
      }),
    )
    .mockResolvedValueOnce('新结果')
  const f = await fixture(file())
  await f.click('本机识字', 2)
  expect(run).toHaveBeenCalledTimes(1)
  expect(f.onPending).toHaveBeenLastCalledWith(true)
  const signal = run.mock.calls[0][2]
  await f.render(file())
  expect(signal.aborted).toBe(true)
  await f.click('本机识字')
  await act(async () => finish('迟到的旧结果'))
  expect(f.onPending).toHaveBeenLastCalledWith(false)
  expect(f.onResult).toHaveBeenLastCalledWith('新结果')
  expect(f.host.querySelector('textarea')?.value).toBe('新结果')
  await f.click('追加', 2)
  expect(f.append).toHaveBeenCalledTimes(1)
  expect(f.append).toHaveBeenCalledWith('新结果')
  expect(f.onResult).toHaveBeenLastCalledWith(undefined)
})

it('只交接区域文字，不把旁边的图注或文本位置当作识字来源，接受后才关闭', async () => {
  const rect = { x: 0.1, y: 0.1, w: 0.7, h: 0.25 }
  const pdf = {} as PDFDocumentProxy
  const source = { paperId: 'paper', page: 8, quote: '附近图注', start: 1, end: 5, rect }
  run.mockResolvedValue('识别')
  const f = await fixture({ pdf, source })
  await f.click('本机识字')
  await f.render({ pdf, source: { ...source, quote: '新图注' } })
  await f.click('询问 Vell', 2)
  expect(f.prepare).toHaveBeenCalledTimes(1)
  const first = f.prepare.mock.calls[0][0]
  expect(first.isolated).toBe(true)
  expect(first.materials).toEqual([
    {
      text: '识别',
      label: '框选识别 · 第 8 页',
      captureOrigin: 'ocr',
      source: { paperId: 'paper', page: 8, quote: '', rect },
    },
  ])
  expect(f.close).not.toHaveBeenCalled()
  await f.click('翻译文字')
  const second = f.prepare.mock.calls[1][0]
  first.onAccepted?.()
  expect(f.close).not.toHaveBeenCalled()
  second.onAccepted?.()
  second.onAccepted?.()
  expect(f.close).toHaveBeenCalledTimes(1)
})

it('截图不产生 PDF 关联，更换图片后旧确认不关闭新图片', async () => {
  run.mockResolvedValue('已识别')
  const f = await fixture(file())
  await f.click('本机识字')
  await f.click('询问 Vell')
  const request = f.prepare.mock.calls[0][0]
  expect(request.materials).toEqual([{ label: '截图识别', text: '已识别', captureOrigin: 'ocr' }])
  await f.render(file())
  request.onAccepted?.()
  expect(f.close).not.toHaveBeenCalled()
  expect(f.host.querySelector('textarea')).toBeNull()
})
