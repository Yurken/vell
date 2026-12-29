import { openSkill } from './openSkill'
import { expect, test, type Page } from '@playwright/test'
import { expectNote } from './noteEditor'
import { calls, project, question, send, setup, transport } from './assistantFixture'
const modal = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const act = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
async function host(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string, bytes: Uint8Array, options: { headers: Record<string, string> }) => {
          if (name !== 'recognize_text') throw Error('不应调用 ' + name)
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
          const language = options.headers['x-vell-language']
          sessionStorage.setItem(
            'ocr',
            JSON.stringify({
              language,
              signature: view.getUint32(0),
              width: view.getUint32(16),
              height: view.getUint32(20),
            }),
          )
          if (language === 'zh-Hant') throw '未安装相应语言。'
          if (language === 'en') await new Promise<void>((r) => Object.assign(window, { finishOcr: r }))
          return '原始识别结果'
        },
      },
    })
  })
}
const call = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('ocr') ?? 'null'))
async function frame(page: Page) {
  const box = await page.locator('.rd-sheet[aria-current=page] .rd-draw').boundingBox()
  if (!box) throw Error('页面未加载')
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.18)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.29, { steps: 8 })
  await page.mouse.up()
}

test('截图在本机识字后可修订并追加，取消忽略迟到响应，未调用模型', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await host(page)
  await page.keyboard.press('Alt+Shift+v')
  const modal = page.getByRole('dialog', { name: '快速摘录' })
  await modal.locator('input[type=file]').setInputFiles('src-tauri/icons/128x128.png')
  await page.getByLabel('摘录内容').fill('我的备注')
  expect(await call(page)).toBeNull()
  await page.getByLabel('识别语言').selectOption('zh-Hant')
  await act(page, '本机识字')
  await expect(modal).toContainText('未安装相应语言')
  await page.getByLabel('识别语言').selectOption('en')
  await act(page, '本机识字')
  await expect
    .poll(() => call(page))
    .toEqual({ language: 'en', signature: 0x89504e47, width: 128, height: 128 })
  await act(page, '停止等待')
  await page.evaluate(() => (window as Window & typeof globalThis & { finishOcr: () => void }).finishOcr())
  await expect(page.getByLabel('识别结果')).toHaveCount(0)
  await page.getByLabel('识别语言').selectOption('auto')
  await act(page, '本机识字')
  await page.getByLabel('识别结果').fill('校正后的内容')
  await act(page, '追加到摘录')
  await expect(page.getByLabel('摘录内容')).toHaveValue('我的备注\n\n校正后的内容')
  await act(page, '存为笔记')
  await expectNote(page, '我的备注\n\n校正后的内容')
  await expect(page.locator('.nt-source .cite')).toBeVisible()
})

test('框选识别只传入所选区域，送给 Vell 前能编辑文字并保留页码', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await host(page)
  await act(page, '标注工具')
  await act(page, '框选')
  await frame(page)
  await act(page, '本机识字')
  await expect(page.getByLabel('识别结果')).toHaveValue('原始识别结果')
  const crop = await call(page)
  expect(crop.width).toBeLessThan(720)
  expect(crop.width).toBeGreaterThan(120)
  expect(crop.height).toBeLessThan(450)
  await page.getByLabel('识别结果').fill('图注内容')
  await act(page, '翻译文字')
  await expect(page.locator('.assistant-files button').first()).toHaveAttribute('title', '图注内容')
  await expect(page.locator('.assistant-files')).toContainText('第 1 页')
  await expect(page.getByLabel('询问 Vell', { exact: true })).toHaveValue(/翻译识别文本/)
})

test('保留原稿后可继续校正，接受后仅发送识别文字，不附当前页及历史', async ({ page }) => {
  await setup(page)
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await send(page, '旧会话内容')
  await expect(page.getByText('合成回复 1', { exact: true })).toBeVisible()
  await question(page).fill('未发问题')
  const scope = page.getByRole('button', { name: '工作范围 · 当前项目', exact: true })
  await expect(scope).toBeVisible()
  await host(page)
  await act(page, '标注工具')
  await act(page, '框选')
  await frame(page)
  const editor = modal(page, '框选标注')
  await act(page, '本机识字')
  const result = editor.getByLabel('识别结果')
  await result.fill('局部校正')
  await editor.getByRole('button', { name: '询问 Vell' }).click()
  await act(page, '保留原稿')
  await expect(result).toHaveValue('局部校正')
  await expect(page.locator('#question')).toHaveValue('未发问题')
  await expect(scope).toBeVisible()
  await result.fill('单位修订为 300 μm')
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  await act(page, '继续编辑')
  await expect(result).toHaveValue('单位修订为 300 μm')
  await editor.getByRole('button', { name: '询问 Vell' }).click()
  await act(page, '替换草稿')
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('button', { name: '工作范围 · 仅本轮资料' })).toBeVisible()
  await expect(question(page)).toHaveValue(/解释识别文本/)
  await expect(page.locator('.assistant-files .selected-quote')).toHaveCount(1)
  await act(page, '本次资料')
  const preview = modal(page, '本次资料')
  await expect(preview).toContainText('单位修订为 300 μm')
  await expect(preview).toContainText('不附带历史对话')
  await expect(preview).not.toContainText(/旧会话内容|未发问题|原始识别结果/)
  expect(await calls(page)).toHaveLength(1)
  await preview.getByRole('button', { name: '取消', exact: true }).click()
  await transport(page)
  await act(page, '发送')
  await expect.poll(async () => (await calls(page)).length).toBe(2)
  const actual = (await calls(page))[1]
  expect(actual.prompt).toContain('单位修订为 300 μm')
  expect(actual.prompt).not.toMatch(/旧会话内容|未发问题|原始识别结果/)
  expect(actual.page).toBeFalsy()
  expect(actual).not.toHaveProperty('workspace')
  expect(actual.history).toEqual([])
})

test('框选识字直接存为笔记保留页码、框选区域及已输入的备注', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await host(page)
  await act(page, '标注工具')
  await act(page, '框选')
  await frame(page)
  const editor = modal(page, '框选标注')
  await editor.getByLabel('备注', { exact: true }).fill('我的说明')
  await act(page, '本机识字')
  await editor.getByLabel('识别结果').fill('经校正的图中文字')
  await editor.getByRole('button', { name: '存为笔记' }).click()
  await expect(editor).toHaveCount(0)
  const p = await project(page)
  const notes = p.notes.filter((note) => note.text.includes('经校正的图中文字'))
  expect(notes).toHaveLength(1)
  expect(notes[0].text).toBe('我的说明\n\n经校正的图中文字')
  expect(notes[0].source).toMatchObject({
    paperId: p.papers[0].id,
    page: 1,
    quote: '',
    rect: expect.any(Object),
  })
})

test('临时识字先留在临时摘录，回看原区域后勾选保留才写入项目', async ({ page }) => {
  await page.goto('/')
  await act(page, '文献库')
  await openSkill(page, '临时阅读')
  const reader = modal(page, '临时阅读')
  await expect(reader).toBeVisible()
  await host(page)
  await reader.getByLabel('选择临时 PDF').setInputFiles('docs/vell-research-plan.pdf')
  await expect(reader.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await act(page, '框选识字')
  await frame(page)
  const box = modal(page, '框选识字')
  await act(page, '本机识字')
  await box.getByLabel('识别结果').fill('仅在临时窗口校正')
  await expect(box.getByRole('button', { name: '询问 Vell' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await act(page, '继续编辑')
  await expect(box.getByLabel('识别结果')).toHaveValue('仅在临时窗口校正')
  await act(page, '加入临时摘录')
  await act(page, '临时摘录 · 1')
  const list = modal(page, '临时摘录')
  await expect(list).toContainText('识别文字')
  await expect(list).toContainText('仅在临时窗口校正')
  await expect(list.getByLabel('选择第 1 条摘录')).not.toBeChecked()
  await list.getByRole('button', { name: '第 1 页' }).click()
  await expect(reader.locator('.rd-marks span').first()).toBeVisible()
  const before = await project(page)
  expect(before.papers).toHaveLength(0)
  expect(before.notes).toHaveLength(0)
  expect(before.messages).toHaveLength(0)
  await act(page, '保留到项目')
  await list.getByLabel('选择第 1 条摘录').check()
  await act(page, '保留 PDF 和所选摘录')
  await expect(reader).toHaveCount(0)
  const after = await project(page)
  expect(after.papers).toHaveLength(1)
  expect(after.notes).toHaveLength(1)
  expect(after.notes[0]).toMatchObject({
    text: '仅在临时窗口校正',
    source: { paperId: after.papers[0].id, page: 1, quote: '', rect: expect.any(Object) },
  })
})
