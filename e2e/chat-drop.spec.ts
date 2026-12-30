import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { button, calls, pastePictures, project, question, reads, setup } from './assistantFixture'
import { setupShortcut } from './shortcutHost'
import { blankPaper } from './blankPaper'

const paper = readFileSync('docs/vell-research-plan.pdf')
const materials = (p: Page) => p.getByRole('dialog', { name: '本次资料' })
async function drag(
  p: Page,
  entries: Record<string, string | Buffer>,
  selector = '#question',
  events = ['dragover', 'drop'],
) {
  await p.locator(selector).evaluate(
    (target, { files, events }) => {
      const dataTransfer = new DataTransfer()
      for (const [name, data] of files)
        dataTransfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name))
      for (const type of events)
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
    },
    {
      files: Object.entries(entries).map(([name, data]) => [name, Buffer.from(data).toString('base64')]),
      events,
    },
  )
}

test('Vell 粘贴图片可预览和撤销，回车直接发给本轮模型', async ({ page: p }) => {
  await setup(p, true)
  const input = question(p)
  await input.fill('图中有什么？')
  expect(await pastePictures(input, 0)).toBe(false)
  expect(await pastePictures(input, 2)).toBe(true)
  await expect(input).toHaveValue('图中有什么？')
  await expect(input).toBeFocused()
  await expect(p.locator('.chat-images img')).toHaveCount(2)
  const src = await p.getByAltText('粘贴图片 2').getAttribute('src')
  expect(src).toMatch(/^data:image\/png;base64,/)
  await button(p, '预览 粘贴图片 2').press('Enter')
  await expect(p.getByRole('dialog').getByAltText('粘贴图片 2')).toHaveAttribute('src', src!)
  await p.keyboard.press('Escape')
  await button(p, '移除 粘贴图片 1').click()
  await button(p, '本次资料').click()
  await expect(materials(p).getByAltText('粘贴图片 2')).toHaveAttribute('src', src!)
  await expect(materials(p)).toContainText('不附带历史会话')
  await button(p, '确认范围').click()
  expect(await calls(p)).toHaveLength(0)
  await expect(p.locator('.chat-images img')).toHaveCount(1)
  await input.press('Enter')
  await expect(p.getByRole('dialog', { name: '发送预览' })).toHaveCount(0)
  await expect(p.getByText('合成回复 1')).toBeVisible()
  await expect(p.locator('.chat-images')).toHaveCount(0)
  const [request] = await calls(p)
  expect(request.images).toEqual([src])
  expect(request.prompt).toBe('图中有什么？')
  expect(request.workspace).toBeUndefined()
  expect(request.mcpEnabled).toBeUndefined()
  expect(JSON.stringify(await project(p))).not.toContain('data:image/')
  await input.fill('接下来呢？')
  await input.press('Enter')
  await expect(p.getByText('合成回复 2')).toBeVisible()
  const next = (await calls(p))[1]
  expect(next.images).toBeUndefined()
  expect(next.history).toEqual([])
})

test('Vell 可分批粘贴多张小图，锁定及新会话不会误带图片', async ({ page: p }) => {
  await setup(p)
  const input = question(p)
  await p.emulateMedia({ colorScheme: 'dark' })
  await p.setViewportSize({ width: 920, height: 630 })
  await pastePictures(input, 4, 'image/jpeg')
  await expect(p.locator('.chat-images img')).toHaveCount(4)
  await pastePictures(input, 8)
  await expect(p.locator('.chat-images img')).toHaveCount(12)
  await expect(p.locator('.chat-image-size')).toContainText(/共 12 张图片.*16 MiB/)
  await expect(button(p, '预览 粘贴图片 12')).toBeInViewport()
  await button(p, '预览 粘贴图片 12').click()
  await expect(p.getByRole('dialog').getByAltText('粘贴图片 12')).toBeVisible()
  await p.keyboard.press('Escape')
  expect(await p.locator('.composer').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
    1,
  )
  await button(p, '新会话').click()
  await expect(p.locator('.chat-images')).toHaveCount(0)
  await pastePictures(input, 1, 'image/webp')
  await expect(input).toHaveAttribute('placeholder', '请解读图片。')
  await button(p, '本次资料').click()
  await p.evaluate(() => window.dispatchEvent(new Event('vell-cover')))
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(p.locator('.chat-images')).toHaveCount(0)
  await expect(button(p, '执行任务')).toBeDisabled()
  await pastePictures(input, 8)
  await button(p, '执行任务').click()
  await expect(p.getByText('合成回复 1')).toBeVisible()
  expect((await calls(p))[0].images).toHaveLength(8)
})

test('Vell 两张大图合计超限时保留原有草稿，随后可继续加图', async ({ page: p }) => {
  await setup(p)
  const input = question(p)
  await input.fill('保留这段问题')
  await pastePictures(input)
  await expect(p.locator('.chat-images img')).toHaveCount(1)
  await input.evaluate(async (el) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1800
    const ctx = canvas.getContext('2d')!
    const pixels = ctx.createImageData(canvas.width, canvas.height)
    let seed = 3
    for (let i = 0; i < pixels.data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      pixels.data[i] = i % 4 === 3 ? 255 : seed >>> 24
    }
    ctx.putImageData(pixels, 0, 0)
    const png = await new Promise<Blob>((done) => canvas.toBlob((v) => done(v!)))
    if (png.size <= 8 * 1024 ** 2 || png.size > 16 * 1024 ** 2) throw Error('测试图大小不符合预期')
    const data = new DataTransfer()
    for (const name of ['a.png', 'b.png']) data.items.add(new File([png], name, { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(p.locator('.toast')).toContainText('合计超过 16 MiB')
  await expect(input).toHaveValue('保留这段问题')
  await expect(p.locator('.chat-images img')).toHaveCount(1)
  await pastePictures(input, 5)
  await expect(p.locator('.chat-images img')).toHaveCount(6)
})

test('拖入对话保留问题、去重、移除，发送前预览且不将附件写进项目', async ({ page: p }) => {
  await setup(p, true)
  await question(p).fill('对照条件')
  const files = { '记录.md': '临时材料X1', '测量.csv': 'a,b\n2,3' }
  await drag(p, files, '#question', ['dragover'])
  await expect(p.locator('.chat-drop')).toContainText('松开')
  await expect(p.locator('.drop')).toHaveCount(0)
  await drag(p, files, '#right .side-list')
  await expect(p.locator('.chat-drop')).toHaveCount(0)
  await expect(question(p)).toHaveValue('对照条件')
  await expect(question(p)).toBeFocused()
  await expect(button(p, '移除 测量.csv')).toBeVisible()
  await drag(p, { '记录.md': '临时材料X1' })
  await expect(p.locator('.toast')).toContainText('文件已在')
  await expect(button(p, '移除 记录.md')).toHaveCount(1)
  await button(p, '移除 测量.csv').click()
  await button(p, '本次资料').click()
  await expect(p.getByRole('dialog')).toContainText('临时材料X1')
  expect(await calls(p)).toHaveLength(0)
  await button(p, '取消').click()
  await expect(button(p, '移除 记录.md')).toBeVisible()
  await button(p, '执行任务').click()
  await expect(p.getByText('合成回复 1')).toBeVisible()
  const [request] = await calls(p)
  expect(request.prompt).not.toContain('临时材料X1')
  expect((await reads(p))[0].text).toContain('临时材料X1')
  expect(request.prompt).not.toContain('测量.csv')
  expect(JSON.stringify(await project(p))).not.toContain('临时材料X1')
  await expect(p.locator('.assistant-files')).toHaveCount(0)
})

test('本地 PDF 和文本可混拖，取消不改变范围，多页没有伪造的项目出处', async ({ page: p }) => {
  await setup(p)
  await question(p).fill('概述')
  await drag(p, { '保留.txt': '旧材料' })
  await expect(button(p, '移除 保留.txt')).toBeVisible()
  await drag(p, { '文献.PDF': paper, '补充.txt': '新材料' })
  // 等待第一页加载完成，避免预览展开时取消按钮移出点击位置。
  await expect(materials(p).getByRole('checkbox', { name: '文献.PDF · 第 1 页' })).toBeVisible()
  await button(p, '取消').click()
  await expect(materials(p)).toHaveCount(0)
  await expect(button(p, '移除 补充.txt')).toHaveCount(0)
  await expect(button(p, '移除 保留.txt')).toBeVisible()
  await drag(p, { '文献.PDF': paper, '空白.pdf': blankPaper(), '补充.txt': '新材料' })
  await p.getByLabel('多页范围').fill('6,7')
  await button(p, '勾选多页').click()
  await expect(materials(p)).toContainText('已选择 2 页')
  await p.getByLabel('拖入的 PDF').selectOption({ index: 2 })
  await expect(materials(p)).toContainText('没有可提取的文字')
  await p.getByLabel('拖入的 PDF').selectOption({ index: 1 })
  await p.getByLabel('资料页码').fill('6')
  await expect(p.getByRole('checkbox', { name: /文献.PDF · 第 6 页/ })).toBeChecked()
  await button(p, '确认范围').click()
  const removePage = button(p, '移除 文献.PDF · 第 7 页')
  await removePage.click()
  await expect(removePage).toHaveCount(0)
  await expect(button(p, '移除 文献.PDF · 第 6 页')).toBeVisible()
  await question(p).press('Enter')
  await expect(p.getByRole('dialog', { name: '发送预览' })).toHaveCount(0)
  await expect(p.getByText('合成回复 1')).toBeVisible()
  const [request] = await calls(p)
  expect(request.prompt).not.toMatch(/新材料|旧材料/)
  expect((await reads(p)).filter((m) => m.id.startsWith('M')).map((m) => m.text)).toEqual(
    expect.arrayContaining(['新材料', '旧材料']),
  )
  expect(request.locationCount).toBe(1)
  expect(JSON.parse(request.prompt.split('\n').at(-1)!)).toEqual([{ id: 'L1', title: '文献.PDF', page: 6 }])
  expect(request.prompt).not.toMatch(/选中原句|第 7 页|按需询问时间范围或筛选标准|%PDF|空白.pdf/)
  expect((await reads(p)).filter((m) => m.id.startsWith('L'))).toMatchObject([
    { page: 6, text: expect.stringContaining('选中原句') },
  ])
  const saved = await project(p)
  expect(saved.papers).toHaveLength(0)
  expect(saved.messages[0].source).toBeUndefined()
  expect(saved.messages[0].materialSources ?? []).toHaveLength(0)
})

test('拖入文稿和网页只取正文，异常文件整批拒绝且不会转到全局导入', async ({ page: p }) => {
  await p.goto('/')
  await question(p).fill('检查')
  const doc = zipSync({
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>研究条件</w:t></w:r></w:p></w:body></w:document>',
    ),
  })
  await drag(p, {
    '草稿.docx': Buffer.from(doc),
    '摘录.html': '<article>公开资料<script>secret</script></article>',
  })
  await expect(button(p, '移除 草稿.docx')).toBeVisible()
  await button(p, '本次资料').click()
  await expect(p.getByRole('dialog')).toContainText('研究条件')
  await expect(p.getByRole('dialog')).toContainText('公开资料')
  await expect(p.getByRole('dialog')).not.toContainText('secret')
  await button(p, '取消').click()
  await drag(p, { '其他.md': 'other', 'bad.txt': Buffer.from([0, 1]) })
  await expect(p.locator('.toast')).toContainText('UTF-8')
  await expect(button(p, '移除 其他.md')).toHaveCount(0)
  await drag(p, { '资料.vell': 'backup' })
  await expect(p.locator('.toast')).toContainText('无法附加')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await button(p, '新会话').click()
  await expect(p.locator('.assistant-files')).toHaveCount(0)
  await expect(question(p)).toHaveValue('检查')
  await drag(p, { '外部.md': 'outside' }, '#middle')
  await expect(p.getByRole('dialog', { name: '导入文本' })).toBeVisible()
})

test('原生高分屏按对话区分流，PDF 只读预览，路径不在界面显示', async ({ page: p }) => {
  await setupShortcut(p)
  await question(p).fill('比较两份材料')
  await p.evaluate((pdf) => {
    type Args = { path: string; batch?: string[] }
    const ipc = (
      window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args: Args) => Promise<unknown> } }
    ).__TAURI_INTERNALS__
    const invoke = ipc.invoke.bind(ipc)
    ipc.invoke = async (cmd, args) => {
      if (cmd === 'preview_pdf') return Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0)).buffer
      if (cmd === 'read_drop_file' && args.batch?.length === 2)
        return new TextEncoder().encode('本地记录').buffer
      return invoke(cmd, args)
    }
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })
    const mac = /Mac/.test(navigator.platform)
    const r = document.querySelector('#question')!.getBoundingClientRect()
    const scale = mac ? 1 : 2
    const position = { x: scale * (r.x + 15), y: scale * (r.y + 15) }
    const paths = ['/private/testing/example.txt', '/private/testing/reading.pdf']
    for (const event of ['tauri://drag-enter', 'tauri://drag-drop'])
      window.dispatchEvent(
        new CustomEvent('test-desktop', { detail: { event, payload: { paths, position } } }),
      )
  }, paper.toString('base64'))
  await expect(materials(p).getByRole('checkbox', { name: 'reading.pdf · 第 1 页' })).toBeVisible()
  await button(p, '勾选全文').click()
  await expect(materials(p)).toContainText('已选择 9 页')
  await button(p, '确认范围').click()
  await button(p, '本次资料').click()
  await expect(p.getByRole('dialog')).toContainText('本地记录')
  await expect(p.getByRole('dialog')).not.toContainText('/private/testing')
  expect(await p.evaluate(() => sessionStorage.getItem('model'))).toBeNull()
})

test('异步拖入在锁定与新会话时撤销，解锁后可以继续添加截图识别文字', async ({ page: p }) => {
  await setupShortcut(p)
  await question(p).fill('保持草稿')
  await p.evaluate(() => {
    const host = (
      window as unknown as {
        __TAURI_INTERNALS__: { invoke: (cmd: string, args: { path: string }) => Promise<unknown> }
      }
    ).__TAURI_INTERNALS__
    const invoke = host.invoke.bind(host)
    host.invoke = async (cmd, args) => {
      if (cmd === 'read_drop_file') {
        if (args.path.endsWith('.png')) {
          const c = document.createElement('canvas')
          c.getContext('2d')!.fillText('OCR', 8, 22)
          return Uint8Array.from(atob(c.toDataURL().split(',')[1]), (ch) => ch.charCodeAt(0)).buffer
        }
        await new Promise<void>((resolve) =>
          window.addEventListener('finish-read', () => resolve(), { once: true }),
        )
        return new TextEncoder().encode('过期资料').buffer
      }
      if (cmd === 'recognize_text') return '本机识别文字'
      return invoke(cmd, args)
    }
  })
  const sendDrop = (name: string) =>
    p.evaluate((name) => {
      const r = document.querySelector('#question')!.getBoundingClientRect()
      const scale = /Mac/.test(navigator.platform) ? 1 : devicePixelRatio
      const position = { x: (r.x + 20) * scale, y: (r.y + 20) * scale }
      window.dispatchEvent(
        new CustomEvent('test-desktop', {
          detail: { event: 'tauri://drag-drop', payload: { paths: ['/tmp/' + name], position } },
        }),
      )
    }, name)
  for (const change of ['new', 'lock']) {
    await sendDrop('delay.md')
    await expect(p.locator('.chat-drop')).toContainText('正在读取')
    if (change === 'new') await button(p, '新会话').click()
    else await p.evaluate(() => window.dispatchEvent(new Event('vell-cover')))
    await p.evaluate(() => window.dispatchEvent(new Event('finish-read')))
    await expect(p.locator('.chat-drop')).toHaveCount(0)
    await expect(p.locator('.assistant-files')).toHaveCount(0)
  }
  await sendDrop('摘录.png')
  await expect(button(p, '移除 摘录.png · 识别文字')).toBeVisible()
  await button(p, '本次资料').click()
  await expect(p.getByRole('dialog')).toContainText('本机识别文字')
  await expect(p.getByRole('dialog')).not.toContainText('过期资料')
  await expect(p.getByRole('dialog')).not.toContainText('data:image')
})
