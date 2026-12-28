// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createProject, type EditProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { DroppedBibliography } from './DroppedBibliography'

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn())
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function file(name: string, text: string) {
  return Object.assign(new File([text], name), { text: vi.fn(async () => text) })
}

async function mount(input: File) {
  const project = createProject('研究项目')
  project.view = 'write'
  project.filter = '筛选条件'
  project.papers.push({ ...createPaper('pdf', '全文.pdf', 30), doi: '10.1/p' })
  project.candidates = [
    { id: 'd', title: '已有', authors: 'Lin', year: '2024', doi: '', abstract: '', tags: '' },
  ]
  const edit = vi.fn<EditProject>((change) => change(project))
  const close = vi.fn()
  const notify = vi.fn()
  const el = document.createElement('div')
  const root = createRoot(el)
  const render = (file: File) =>
    act(async () =>
      root.render(
        <DroppedBibliography project={project} file={file} close={close} edit={edit} notify={notify} />,
      ),
    )
  await render(input)
  const button = (label: string) => {
    const found = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === label || b.getAttribute('aria-label') === label,
    )
    expect(found, label).toBeDefined()
    return found!
  }
  const checks = () => [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
  const click = (label: string) => act(async () => button(label).click())
  return {
    el,
    edit,
    project,
    notify,
    close,
    render,
    click,
    button,
    checks,
    unmount: () => act(async () => root.unmount()),
  }
}

const bib = [
  '@article{p,title={已有全文的另一种题名},doi={https://doi.org/10.1/P}}',
  '@article{d,title={已有},year={2024},author={新作者}}',
  '@article{a,title={新增甲},doi={10.1/a}}',
  '@article{d2,title={别名},doi={10.1/A},abstract={合并的摘要}}',
  '@article{b,title={新增乙}}',
  '@article{c,year={2026}}',
].join('\n')

it('直接预览文件，已入库、重复和不完整记录不可选，勾选及取消不触发编辑、导航或网络', async () => {
  const ui = await mount(file('拖入.BIB', bib))
  try {
    expect(ui.el.querySelector('dialog[open]')?.getAttribute('aria-label')).toBe('导入书目')
    const text = ui.el.textContent!
    for (const hint of [
      '拖入.BIB',
      '共 6 条 · 可加入 2 条',
      '已有全文',
      '已在书目',
      '重复',
      '缺少题名',
      '合并的摘要',
    ])
      expect(text).toContain(hint)
    expect(text).not.toContain('核对字段')
    expect(text).not.toContain('加入并对比')
    expect(ui.checks().map((c) => c.disabled)).toEqual([true, true, false, true, false, true])
    expect(ui.checks().map((c) => c.checked)).toEqual([false, false, true, false, true, false])
    await ui.click('取消全选')
    expect(ui.button('加入项目 · 0').disabled).toBe(true)
    await ui.click('全选可加入项')
    await ui.click('取消')
    expect(ui.close).toHaveBeenCalledWith()
    expect(ui.edit).not.toHaveBeenCalled()
    expect(ui.project.filter).toBe('筛选条件')
    expect(ui.project.view).toBe('write')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    await ui.unmount()
  }
})

it('只写入选中的 BibTeX 条目，保留已入库字段，成功后才请求跳转', async () => {
  const ui = await mount(file('文献.bibtex', bib))
  try {
    await act(async () => ui.checks()[4].click())
    expect(ui.edit).not.toHaveBeenCalled()
    await ui.click('加入项目 · 1')
    expect(ui.project.candidates).toMatchObject([
      { title: '新增甲', bibKey: 'a', abstract: '合并的摘要' },
      { title: '已有', authors: 'Lin' },
    ])
    expect(ui.project.papers[0].title).toBe('全文')
    expect(ui.edit).toHaveBeenCalledOnce()
    expect(ui.notify).toHaveBeenCalledWith('已加入 1 条书目')
    expect(ui.close).toHaveBeenCalledWith(true)
    expect(ui.edit).toHaveBeenCalledBefore(ui.close)
  } finally {
    await ui.unmount()
  }
})

it('同名文件替换时忽略迟到结果，RIS 可跨页勾选', async () => {
  let finish!: (text: string) => void
  const slow = file('引用.ris', '')
  slow.text.mockImplementation(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve
      }),
  )
  const ui = await mount(slow)
  try {
    expect(ui.el.textContent).toContain('正在读取书目')
    const rows = Array.from({ length: 26 }, (_, i) => 'TY  - JOUR\nTI  - 题名 ' + i + '\nER  -\n')
    await ui.render(file('引用.ris', rows.join('')))
    await act(async () => finish('TY  - JOUR\nTI  - 迟到的条目\nER  -\n'))
    expect(ui.el.textContent).not.toContain('迟到的条目')
    await ui.click('取消全选')
    await ui.click('下一页')
    await act(async () => ui.checks()[0].click())
    await ui.click('上一页')
    expect(ui.checks().every((c) => !c.checked)).toBe(true)
    await ui.click('加入项目 · 1')
    expect(ui.project.candidates?.map((c) => c.title)).toEqual(['题名 25', '已有'])
    expect(ui.close).toHaveBeenCalledWith(true)
  } finally {
    await ui.unmount()
  }
})

it('识别读取失败、无效格式、编码和超限，不误用上一次预览', async () => {
  const ui = await mount(file('正常.bib', bib))
  try {
    const tooLarge = file('过大.bib', '')
    Object.defineProperty(tooLarge, 'size', { value: 8 * 1024 * 1024 + 1 })
    const unreadable = file('不可用.ris', '')
    unreadable.text.mockRejectedValue(new Error('read failed'))
    for (const [next, hint] of [
      [tooLarge, '8 MiB'],
      [unreadable, '无法读取'],
      [file('损坏.bib', '@article{a,title={坏的内容}'), '格式不完整'],
      [file('编码.ris', 'TY  - JOUR\nTI  - \uFFFD\nER  -\n'), 'UTF-8'],
      [file('非书目.txt', bib), '请选择 RIS 或 BibTeX'],
    ] as const) {
      await ui.render(next)
      expect(ui.el.querySelector('[role="alert"]')?.textContent).toContain(hint)
      expect(ui.checks()).toHaveLength(0)
    }
    expect(tooLarge.text).not.toHaveBeenCalled()
    await ui.click('关闭')
    expect(ui.close).toHaveBeenCalledWith()
    expect(ui.edit).not.toHaveBeenCalled()
  } finally {
    await ui.unmount()
  }
})
