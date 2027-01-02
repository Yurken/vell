// @vitest-environment jsdom
import { act, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, expect, it, vi } from 'vitest'
import { AnnotationDialogs } from './AnnotationDialogs'
import { ReadingRemarks } from './ReadingRemarks'
import { recognize } from './ocr'
import type { PdfAnnotation } from './shared'
import type { AnnotationTools } from './useAnnotations'

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }))
vi.mock('./ocr', () => ({ recognize: vi.fn() }))
vi.mock('../../shared/ui', async () => ({
  ...(await import('../../shared/IconButton')),
  TaskPanel: ({ children }: PropsWithChildren) => children,
}))

const frame = { paperId: 'p', page: 2, quote: '', rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }
const entry = { id: 'a', source: { ...frame, quote: '图 1', start: 1, end: 4 }, note: '样本量' }
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function render(mark: PdfAnnotation, mode: 'new' | 'saved' | 'list') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  root = createRoot(host)
  const actions = { onClip: vi.fn(), onInsert: vi.fn(), onUses: vi.fn(), onMore: vi.fn() }
  const save = vi.fn()
  const close = vi.fn()
  const tools = {
    editing: mark,
    saved: mode === 'new' ? undefined : mark,
    annotations: [mark],
    dock: 'right',
    save,
    close,
  } as unknown as AnnotationTools
  await act(async () => {
    root.render(
      mode === 'list' ? (
        <ReadingRemarks tools={tools} {...actions} paperId="p" page={2} />
      ) : (
        <AnnotationDialogs tools={tools} {...actions} pdf={{} as PDFDocumentProxy} />
      ),
    )
  })
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)
  const click = (name: string) => act(async () => button(name)!.click())
  return { ...actions, button, click, save, close }
}

it('识字时不允许查看引用，完成后先保存校正文字再打开该标注的引用', async () => {
  let finish!: (text: string) => void
  vi.mocked(recognize).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const f = await render(entry, 'saved')
  await f.click('本机识字')
  expect(f.button('查看引用')?.disabled).toBe(true)
  await act(async () => finish('校正值 123'))
  await f.click('保存并查看引用')
  expect(f.save).toHaveBeenCalledWith({ ...entry, note: '样本量\n\n校正值 123' })
  expect(f.onUses).toHaveBeenCalledWith('p', 'a')
  expect(f.save.mock.invocationCallOrder[0]).toBeLessThan(f.onUses.mock.invocationCallOrder[0])
})

it('从新框选进入更多选区操作时保留区域，未改动时不额外创建标注', async () => {
  const f = await render({ id: 'a', source: frame, note: '' }, 'new')
  await f.click('更多选区操作')
  expect(f.save).not.toHaveBeenCalled()
  expect(f.close).toHaveBeenCalledOnce()
  expect(f.onMore).toHaveBeenCalledWith(frame)
})

it('只解除题注也要保存后查看引用，原框和备注保留', async () => {
  const f = await render(entry, 'saved')
  await f.click('解除题注关联')
  await f.click('保存并查看引用')
  expect(f.save).toHaveBeenCalledWith({ ...entry, source: frame })
  expect(f.onUses).toHaveBeenCalledWith('p', 'a')
})

it('查看未改动的标注不生成额外历史，也不会将标注插入文稿或存为笔记', async () => {
  const f = await render(entry, 'saved')
  await f.click('查看引用')
  expect(f.close).toHaveBeenCalledOnce()
  expect(f.onUses).toHaveBeenCalledWith('p', 'a')
  expect(f.save).not.toHaveBeenCalled()
  expect(f.onClip).not.toHaveBeenCalled()
  expect(f.onInsert).not.toHaveBeenCalled()
})

it('新标注入稿保留原框与题注，采纳文本只含题注、备注和当前校正结果', async () => {
  vi.mocked(recognize).mockResolvedValueOnce('  123 人 ')
  const f = await render(entry, 'new')
  expect(f.button('查看引用')).toBeUndefined()
  await f.click('本机识字')
  await f.click('用于文稿')
  const text = '图 1\n\n样本量\n\n123 人'
  expect(f.save).toHaveBeenCalledWith({ ...entry, note: '样本量\n\n123 人' })
  expect(f.onInsert).toHaveBeenCalledWith(entry.source, text, {
    id: 'a',
    paperId: 'p',
    field: 'excerpt',
    text,
  })
})

it('侧栏存为笔记时保留纯图片标注的空文本，查看引用不会重复保存', async () => {
  const f = await render({ id: 'b', source: frame, note: '' }, 'list')
  await f.click('存为笔记')
  expect(f.onClip).toHaveBeenCalledWith(frame, '', { id: 'b', paperId: 'p', field: 'excerpt', text: '' })
  await f.click('查看引用')
  expect(f.onUses).toHaveBeenCalledWith('p', 'b')
  expect(f.save).not.toHaveBeenCalled()
})
