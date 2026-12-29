import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { project } from './assistantFixture'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const canvas = (p: Page) => p.getByLabel('绘图画布', { exact: true })
const saved = (p: Page) => expect(p.locator('.save-state')).toHaveText('已保存到本机')
async function open(p: Page) {
  await p.goto('/')
  await p.locator('#left').getByRole('button', { name: '绘图', exact: true }).click()
  await expect(canvas(p)).toBeVisible()
  await expect(p.getByRole('button', { name: /^(框架图|动机图|数据图)$/ })).toHaveCount(0)
  await expect(p.getByRole('dialog')).toHaveCount(0)
}
async function drag(p: Page, x1: number, y1: number, x2: number, y2: number) {
  const rect = (await canvas(p).boundingBox())!
  const x = (n: number) => rect.x + (rect.width * n) / 1000
  const y = (n: number) => rect.y + (rect.width * n) / 1000
  await p.mouse.move(x(x1), y(y1))
  await p.mouse.down()
  await p.mouse.move(x(x2), y(y2), { steps: 10 })
  await p.mouse.up()
}
async function svg(p: Page) {
  await button(p, '导出图片').click()
  const wait = p.waitForEvent('download')
  await button(p, '导出').click()
  const file = await wait
  return readFile(await (await file).path(), 'utf8')
}

test('框架图可编辑、移动分组、锁定连线并导出手绘图，插入后保留快照', async ({ page: p }) => {
  await open(p)
  await button(p, '从模板新建').click()
  await button(p, '双路特征融合').click()
  const image = p.getByRole('img', { name: '双路特征融合' })
  await button(p, '模块 · 图像编码器').dblclick()
  const label = p.getByLabel('元素文字')
  await expect(label).toBeFocused()
  await expect(label).toHaveCSS('box-shadow', 'none')
  await label.fill('图像分支 A & B')
  await expect(image).toContainText('图像分支 A & B')
  const n = button(p, '模块 · 图像分支 A & B')
  const before = Number(await n.getAttribute('x'))
  const edge = canvas(p).locator('path[data-edge]').first()
  const old = await edge.getAttribute('d')
  await drag(p, 72, 48, 87, 53)
  await expect(n).toHaveAttribute('x', String(before + 15))
  await expect(edge).not.toHaveAttribute('d', old!)
  await canvas(p).press('Control+z')
  await expect(n).toHaveAttribute('x', String(before))
  await p.getByLabel('画布风格').selectOption('sketch')
  await saved(p)
  await p.reload()
  await expect(n).toBeVisible()
  await expect(p.getByLabel('画布风格')).toHaveValue('sketch')
  await n.click()
  const raw = await svg(p)
  expect(raw).toContain('图像分支 A &amp; B')
  expect(raw.match(/联合表征/g)).toHaveLength(1)
  expect(raw).toMatch(/width="180mm"/)
  expect(raw).not.toMatch(/data-port|data-node|data-edge|diagram-hit|script|foreignObject|#2770aa/)
  await button(p, '插入文稿').click()
  await p.getByLabel('图注', { exact: true }).fill('多模态融合示意')
  await button(p, '插入').click()
  await expect(p.getByAltText(/嵌入插图/)).toBeVisible()
  await saved(p)
  await p.reload()
  await expect(p.getByAltText(/嵌入插图/)).toBeVisible()
  await p.locator('#left').getByRole('button', { name: '绘图', exact: true }).click()
  await expect(n).toBeVisible()
})

test('动机图可从对照模板创建、复制和回退，窄窗暗色可以键盘操作和删除副本', async ({ page: p }) => {
  await open(p)
  await p.locator('#left').getByRole('button', { name: '暗色', exact: true }).click()
  await button(p, '从模板新建').click()
  await button(p, '方法对比').click()
  await p.setViewportSize({ width: 760, height: 740 })
  await expect(button(p, '类别重叠').last()).toBeVisible()
  await expect(button(p, '类别分离').last()).toBeVisible()
  await button(p, '复制当前图').click()
  await expect(p.getByLabel('画布名称')).toHaveValue('方法对比 (2)')
  await p.getByLabel('画布名称').fill('研究动机')
  const n = button(p, '文字 · 类别边界模糊')
  const x = Number(await n.getAttribute('x'))
  await n.focus()
  await n.press('Space')
  await n.press('ArrowRight')
  await expect(n).toHaveAttribute('x', String(x + 1))
  await n.press('Delete')
  await expect(n).toHaveCount(0)
  await button(p, '撤销绘图更改').click()
  await expect(n).toHaveCount(1)
  expect(await p.locator('.plot-page').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await button(p, '删除当前图').click()
  await button(p, '删除').click()
  await expect(p.getByLabel('画布名称')).toHaveValue('方法对比')
  await button(p, '新建画布').click()
  await expect(p.getByLabel('画布名称')).toHaveValue('未命名画布')
})

test('空白画布支持拖动建图、框选、复制、改线、画笔与本地图片', async ({ page: p }) => {
  await open(p)
  expect((await project(p)).plots ?? []).toHaveLength(0)
  for (const [i, label] of ['数据输入', '分类模块'].entries()) {
    await button(p, '模块').click()
    await drag(p, 100 + i * 450, 90, 290 + i * 450, 180)
    await expect(p.getByLabel('元素文字')).toBeFocused()
    await p.getByLabel('元素文字').fill(label)
  }
  await button(p, '模块 · 数据输入').click()
  await drag(p, 290, 135, 640, 140)
  await p.getByLabel('连线标注').fill('特征')
  await p.getByLabel('连线路径').selectOption('curve')
  await p.getByLabel('箭头', { exact: true }).selectOption('both')
  await p.getByLabel('虚线', { exact: true }).check()
  await drag(p, 45, 45, 830, 238)
  await expect(p.getByText('已选 2 项')).toBeVisible()
  await button(p, '上下居中').click()
  await button(p, '复制元素').click()
  await expect(canvas(p).locator('[data-node]')).toHaveCount(4)
  await expect(canvas(p).locator('[data-edge]')).toHaveCount(2)
  await button(p, '删除所选').click()
  await expect(canvas(p).locator('[data-node]')).toHaveCount(2)
  await button(p, '画笔').click()
  await drag(p, 125, 256, 280, 285)
  await canvas(p).press('Escape')
  await p.getByLabel('选择画布图片').setInputFiles({
    name: '输入.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await expect(canvas(p).locator('[data-node]')).toHaveCount(4)
  await saved(p)
  await p.reload()
  await expect(canvas(p).locator('[data-node]')).toHaveCount(4)
  const raw = await svg(p)
  expect(raw).toContain('<polyline')
  expect(raw).toContain('stroke-dasharray')
  expect(raw).toContain('特征')
  expect(raw).toMatch(/<image[^>]+href="data:image\/png;base64,/)
})

test('第一次粘贴图片时可以继续绘制，图片到达后可单独撤销', async ({ page: p }) => {
  await open(p)
  await canvas(p).evaluate(async (element) => {
    const source = document.createElement('canvas')
    source.width = 1400
    source.height = 900
    source.getContext('2d')!.fillRect(0, 0, 1400, 900)
    const blob = await new Promise<Blob>((resolve) => source.toBlob((png) => resolve(png!)))
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([blob], '截图.png', { type: 'image/png' }))
    const ready = new Promise<void>((resolve) => {
      window.addEventListener('resume-decode', () => resolve(), { once: true })
    })
    const decode = window.createImageBitmap
    window.createImageBitmap = async (image: ImageBitmapSource) => {
      window.createImageBitmap = decode
      await ready
      return decode(image)
    }
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await button(p, '模块').click()
  await drag(p, 60, 60, 215, 126)
  await expect(button(p, '模块 · 新模块')).toBeVisible()
  await p.evaluate(() => window.dispatchEvent(new Event('resume-decode')))
  await expect(canvas(p).locator('[data-node]')).toHaveCount(2)
  await button(p, '撤销绘图更改').click()
  await expect(button(p, '模块 · 新模块')).toBeVisible()
  await expect(canvas(p).locator('[data-node]')).toHaveCount(1)
  await button(p, '重做绘图更改').click()
  await saved(p)
  await p.reload()
  await expect(canvas(p).locator('[data-node]')).toHaveCount(2)
  expect((await project(p)).plots).toHaveLength(1)
})
