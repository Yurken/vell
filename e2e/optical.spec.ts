import { expect, test, type Page } from '@playwright/test'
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
  await expect(page.getByLabel('笔记内容')).toHaveValue('我的备注\n\n校正后的内容')
  await expect(page.locator('.nt-source .cite')).toBeVisible()
})

test('框选识别只传入所选区域，送给 Vell 前能编辑文字并保留页码', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await host(page)
  await act(page, '标注工具')
  await act(page, '框选')
  const box = await page.locator('.rd-draw').boundingBox()
  if (!box) throw Error('页面未加载')
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.18)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.29, { steps: 8 })
  await page.mouse.up()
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
