import { test, expect, type Page, type Locator } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { readFileSync } from 'node:fs'

const button = (el: Page | Locator, name: string) => el.getByRole('button', { name, exact: true })
const pop = (p: Page) => p.getByRole('dialog').last()
const sample = readFileSync('src/features/reader/guide/sample.json', 'utf8')
const open = async (page: Page) => {
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
}
const setup = async (p: Page) => {
  await button(p, '研读文献').click()
  await button(pop(p), '选图或导入图解').click()
  await expect(p.getByAltText('框选论文插图')).toBeVisible()
}
async function crop(p: Page, locator: Locator) {
  const r = (await locator.boundingBox())!
  await p.mouse.move(r.x + r.width * 0.17, r.y + r.height * 0.19)
  await p.mouse.down()
  await p.mouse.move(r.x + r.width * 0.65, r.y + r.height * 0.38, { steps: 8 })
  await p.mouse.up()
}
async function saved(p: Page) {
  await button(p, '研读文献').click()
  await pop(p)
    .getByRole('button', { name: /已保留 · 1/ })
    .click()
  await pop(p)
    .getByRole('button', { name: /架构图解 · 第 1 页/ })
    .click()
  await expect(p.getByAltText('论文原图')).toBeVisible()
}
test('无需模型，从 PDF 进入示例，双向定位、公式、试算和连续精读', async ({ page: p }) => {
  await p.goto('/')
  await open(p)
  await setup(p)
  await button(pop(p), '查看示例').click()
  await expect(p.getByAltText('示例原图')).toBeVisible()
  await expect(p.locator('.fg-equation math').first()).toBeVisible()
  await button(p, '原图 · 叠加位置编码').click()
  await expect(button(p, '定位模块 · 叠加位置编码')).toHaveAttribute('aria-pressed', 'true')
  await button(pop(p), '试算').click()
  await p.getByLabel('A[0,0]', { exact: true }).fill('7')
  await expect(p.locator('.trial-derivation')).toContainText('7.1')
  await button(pop(p), '记入旁注').click()
  await expect(p.getByLabel('模块旁注')).toHaveValue(/示例试算.*逐项相加/)
  await button(p, '定位模块 · 缩放词嵌入').click()
  await expect(button(p, '原图 · 缩放词嵌入')).toHaveAttribute('aria-pressed', 'true')
  await button(pop(p), '连续精读').click()
  await expect(p.locator('.fg-chapter')).toHaveCount(2)
  await button(pop(p), '返回选图').click()
  await expect(button(pop(p), '生成图解')).toBeDisabled()
  await expect(button(pop(p), '存为笔记')).toHaveCount(0)
})
test('框选导入、校正、旁注、保存后可核对原页并转入笔记和文稿', async ({ page: p }) => {
  await p.goto('/')
  await open(p)
  await setup(p)
  await crop(p, p.locator('.fg-photo'))
  const image = p.getByAltText('选区预览')
  await expect(image).toBeVisible()
  await button(pop(p), '图解模型设置').click()
  await expect(p.getByLabel('服务地址')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(image).toBeVisible()
  const width = await image.evaluate((el: HTMLImageElement) => el.naturalWidth)
  const input = pop(p).locator('input[type=file]')
  const choice = p.waitForEvent('filechooser')
  await button(pop(p), '导入图解').click()
  await (
    await choice
  ).setFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(pop(p).getByRole('alert')).toBeVisible()
  await input.setInputFiles({
    name: 'test.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<script>const ARCH_DATA = ' + sample + ';</script><script>document.title="executed"</script>',
    ),
  })
  await expect(p.getByAltText('论文原图')).toBeVisible()
  expect(await p.title()).not.toBe('executed')
  await button(pop(p), '校正模块位置').click()
  await crop(p, p.locator('.fg-photo'))
  const box = button(p, '原图 · 缩放词嵌入')
  await expect.poll(() => box.evaluate((e) => parseFloat(e.style.width))).toBeCloseTo(48, 0)
  await button(pop(p), '旁注').click()
  await p.getByLabel('模块旁注').fill('记录核对结果')
  await button(pop(p), '返回选图').click()
  await button(pop(p), '继续编辑').click()
  await button(pop(p), '保存图解').click()
  await expect(button(pop(p), '图解已保存')).toBeDisabled()
  await button(pop(p), '关闭').click()
  await expect(p.locator('#left .save-state')).toHaveText('已保存到本机')
  await p.reload()
  await saved(p)
  await expect
    .poll(() => p.getByAltText('论文原图').evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBe(width)
  await expect.poll(() => box.evaluate((e) => parseFloat(e.style.width))).toBeCloseTo(48, 0)
  await button(pop(p), '对照原页').click()
  await expect(pop(p).locator('.rd-marks span')).toBeInViewport()
  await button(pop(p), '旁注').click()
  await expect(p.getByLabel('模块旁注')).toHaveValue('记录核对结果')
  await button(pop(p), '存为笔记').click()
  await expect(p.locator('#left .nav').filter({ hasText: '笔记' }).locator('.count')).toHaveText('1')
  await saved(p)
  await button(pop(p), '用于文稿').click()
  await expect(p.getByLabel('段落预览')).toHaveValue(/记录核对结果/)
  await button(p, '插入段落与引用').click()
  const ref = p.locator('.paragraph .cite').first()
  await expect(ref).toContainText('第 1 页')
  await ref.click()
  await expect(p.locator('.rd-marks span').first()).toBeInViewport()
})
test('框选标注可直接带入图解，只发送预览图像，拒绝未提供的正文依据', async ({ page: p }) => {
  await p.goto('/')
  await openModelSettings(p)
  await p.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await p.getByLabel('模型', { exact: true }).fill('vision-test')
  await button(p, '保存设置').click()
  // Install the model bridge before the workspace renders the reader.
  await p.evaluate((raw) => {
    let count = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(cmd: string, args: { request: Record<string, unknown> }) {
          if (cmd !== 'start_figure_guide') return
          const { image, prompt, ...rest } = args.request
          const shown = document.querySelector<HTMLImageElement>('.fg-preview img')!.src
          sessionStorage.setItem(
            'sent' + count,
            JSON.stringify({ match: shown === image, prompt, keys: Object.keys(rest) }),
          )
          const data = JSON.parse(raw)
          for (const node of data.nodes)
            node.evidence = [
              { kind: count ? 'figure' : 'paper', locator: count ? '图中' : '原文', claim: '待核实的解释' },
            ]
          count++
          return JSON.stringify(data)
        },
      },
    })
  }, sample)
  await open(p)
  await button(p, '标注工具').click()
  await button(p, '框选').click()
  await crop(p, p.locator('.rd-sheet[aria-current=page] .rd-draw'))
  await expect(pop(p).getByRole('button', { name: '架构图解' })).toBeVisible()
  await button(pop(p), '架构图解').click()
  await expect(p.getByAltText('选区预览')).toBeVisible()
  await expect(p.getByLabel(/附带第/)).toHaveCount(0)
  await p.getByLabel('关注点').fill('核对残差连接')
  await button(pop(p), '生成图解').click()
  await expect(pop(p).getByRole('alert')).toContainText('未附正文')
  const req = await p.evaluate(() => JSON.parse(sessionStorage.getItem('sent0')!))
  expect(req.match).toBe(true)
  expect(req.prompt).toContain('核对残差连接')
  expect(req.prompt).toContain('未附正文')
  expect(req.keys.sort()).toEqual(['apiKey', 'baseUrl', 'model', 'offline', 'provider', 'taskId'])
  await expect(p.locator('.fg-context')).toHaveCount(0)
  await button(pop(p), '生成图解').click()
  await expect(p.getByAltText('论文原图')).toBeVisible()
  const sent = await p.evaluate(() => JSON.parse(sessionStorage.getItem('sent1')!))
  expect(sent.prompt).toBe(req.prompt)
  await button(pop(p), '依据').click()
  await expect(p.locator('.fg-article')).toContainText('待核实的解释')
})
