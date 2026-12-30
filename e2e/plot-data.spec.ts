import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pngSize } from '../src/features/attachments/images'
import { calls, completedMaterials, connectAgent, question, reads } from './assistantFixture'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const field = (root: Page | Locator, name: string) => root.getByLabel(name, { exact: true })
const chart = (page: Page, name: string) => page.getByRole('img', { name, exact: true })
const editor = (page: Page) => page.getByRole('dialog', { name: '导入绘图数据' })

async function openData(page: Page, dark = false) {
  await page.goto('/')
  await button(page.locator('#left'), '绘图').click()
  if (dark) await button(page.locator('#left'), '暗色').click()
  await button(page, '文件').click()
  await page.getByRole('menuitem', { name: '导入绘图数据' }).click()
}

test('粘贴实验表格后校验缺失值、误差和对数轴，拟合与分析仅使用选定的数据', async ({ page }) => {
  await openData(page)
  await button(page, '粘贴数据').click()
  const dialog = editor(page)
  const text = field(dialog, '绘图数据')
  await field(dialog, '图名').fill('剂量实验')
  await text.fill('剂量\t响应\n0\t1\t2')
  await expect(dialog.getByRole('alert')).toContainText('列数')
  await expect(button(dialog, '创建图表')).toBeDisabled()
  await text.fill(
    [
      '剂量\t响应\t标准差\t备注',
      '0\t1\t0.1\t未公开批号',
      '1\t3\t0.2\tA',
      '2\tNA\t\tB',
      '3\t7\t0.4\tC',
      '4\t9\t0.5\tD',
    ].join('\n'),
  )
  await expect(dialog.getByRole('status')).toContainText('5 行 · 4 列')
  await button(dialog, '创建图表').click()
  await expect(chart(page, '折线图 · 剂量实验')).toBeVisible()
  await expect(page.getByText('1 个缺失值')).toBeVisible()
  await field(page, '绝对误差列').selectOption('标准差')
  await expect(page.getByText('误差线 ± 标准差')).toBeVisible()
  await field(page, 'X 对数').check()
  await expect(page.getByRole('alert')).toContainText('大于零')
  await expect(button(page, '导出图片')).toBeDisabled()
  await button(page, '撤销绘图更改').click()
  await expect(field(page, 'X 对数')).not.toBeChecked()
  await button(page, '重做绘图更改').click()
  await expect(field(page, 'X 对数')).toBeChecked()
  await field(page, 'X 对数').uncheck()
  await button(page, '散点图').click()
  await field(page, '线性拟合').check()
  const fit = page.getByText('y = 2x + 1 · R² 1 · n = 4')
  await expect(fit).toBeVisible()
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(fit).toBeVisible()
  await expect(field(page, '绝对误差列')).toHaveValue('标准差')
  await connectAgent(page)
  await question(page).fill('保留原有任务草稿')
  await button(page, '请 Vell 分析绘图数据').click()
  const data = await completedMaterials(page)
  const requests = await calls(page)
  expect(requests).toHaveLength(1)
  expect(requests[0].prompt).toContain('read_material')
  expect(JSON.stringify(requests)).not.toMatch(/剂量实验|标准差|备注|未公开批号|保留原有任务草稿/)
  expect(await reads(page)).toMatchObject([{ id: 'M1', label: '绘图 · 剂量实验' }])
  expect(JSON.parse(data)).toMatchObject({ 列名: ['剂量', '响应', '标准差'], 绝对误差列: '标准差' })
  expect(data).not.toMatch(/备注|未公开批号/)
  await expect(question(page)).toHaveValue('保留原有任务草稿')
})

async function exportFile(page: Page, format: 'svg' | '300' | '600') {
  await button(page, '导出图片').click()
  const dialog = page.getByRole('dialog', { name: '导出图片' })
  await field(dialog, '导出格式').selectOption(format)
  const saving = page.waitForEvent('download')
  await button(dialog, '导出').click()
  const file = await saving
  expect(file.suggestedFilename()).toBe(format === 'svg' ? '实验比较.svg' : '实验比较.png')
  return readFile(await file.path())
}

test('CSV 分组柱状图可下载独立的 SVG 以及正确尺寸、实际着色的 300 与 600 dpi PNG', async ({ page }) => {
  await openData(page)
  await button(page, '导入 CSV / TSV').click()
  const dialog = editor(page)
  await field(dialog, '选择绘图文件').setInputFiles({
    name: '实验比较.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('\uFEFF模型,基线,优化,备注\r\n"A, B",4,7,保密记录\r\nC,3,9,后续修订'),
  })
  await expect(dialog.getByRole('status')).toContainText('2 行 · 4 列')
  await button(dialog, '创建图表').click()
  await expect(chart(page, '柱状图 · 实验比较')).toBeVisible()
  await field(page, '优化').check()
  await field(page, '画布比例').selectOption('4:3')
  await field(page, '图宽').selectOption('180')
  await field(page, '图题').fill('A & B <复测>')
  await field(page, '纵轴标题').fill('响应时间 (ms)')
  const xml = (await exportFile(page, 'svg')).toString('utf8')
  const svg = await page.evaluate((xml) => {
    const root = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement
    return {
      tag: root.localName,
      width: root.getAttribute('width'),
      height: root.getAttribute('height'),
      text: Array.from(root.querySelectorAll('text'), (node) => node.textContent),
      paths: root.querySelectorAll('path').length,
    }
  }, xml)
  expect(svg).toMatchObject({ tag: 'svg', width: '180mm', height: '135mm' })
  expect(svg.paths).toBeGreaterThan(1)
  expect(svg.text).toEqual(expect.arrayContaining(['A & B <复测>', '响应时间 (ms)', 'A, B', '基线', '优化']))
  expect(xml).not.toMatch(/保密记录|后续修订|<image|<script|NaN|Infinity/)
  await field(page, '图宽').selectOption('85')
  for (const format of ['300', '600'] as const) {
    const file = await exportFile(page, format)
    const dpi = Number(format)
    const pixels = (mm: number) => Math.round((mm * dpi) / 25.4)
    expect(pngSize(file)).toEqual({ width: pixels(85), height: pixels(85 * 0.75) })
    const offset = file.indexOf('pHYs')
    expect(offset).toBeGreaterThan(0)
    expect(file.readUInt32BE(offset + 4)).toBe(Math.round(dpi / 0.0254))
    expect(file.readUInt32BE(offset + 8)).toBe(Math.round(dpi / 0.0254))
    expect(file[offset + 12]).toBe(1)
    const colored = await page.evaluate(async (base64) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + base64
      await image.decode()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0, 300, 150)
      const pixels = ctx.getImageData(0, 0, 300, 150).data
      let count = 0
      for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i] - pixels[i + 2]) > 40) count++
      return count
    }, file.toString('base64'))
    expect(colored).toBeGreaterThan(1000)
  }
})

test('暗色窄窗可以用键盘切换分布图、调整分箱并编辑原表', async ({ page }) => {
  await openData(page, true)
  await page.setViewportSize({ width: 610, height: 690 })
  await button(page, '粘贴数据').press('Enter')
  const dialog = editor(page)
  await field(dialog, '图名').fill('重复测量')
  const input = field(dialog, '绘图数据')
  await input.fill('组 A,组 B\n1,3\n2,6\n4,9\n2,4\n88,2')
  await expect(input).toHaveCSS('box-shadow', 'none')
  await expect(input).toHaveCSS('outline-style', 'none')
  await button(dialog, '创建图表').press('Enter')
  await button(page, '箱线图').press('Enter')
  await field(page, '组 A').check()
  await expect(chart(page, '箱线图 · 重复测量')).toBeVisible()
  await expect(page.getByText(/1.5 倍四分位距/)).toBeVisible()
  await button(page, '直方图').press('Space')
  await field(page, '样本列').selectOption('组 A')
  const bins = field(page, '分箱数')
  await bins.scrollIntoViewIfNeeded()
  await bins.focus()
  await expect(bins).toBeInViewport()
  await bins.press('Enter')
  await expect(page.getByRole('listbox', { name: '分箱数选项' })).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/2 个等宽区间/)).toBeVisible()
  await button(page, '编辑绘图数据').click()
  const edit = page.getByRole('dialog', { name: '编辑绘图数据' })
  await field(edit, '绘图数据').fill('组 A,组 B\n1,2\n2,4\n3,6')
  await button(edit, '应用数据').click()
  await expect(page.getByText('3 行 · 2 列')).toBeVisible()
  await expect(chart(page, '直方图 · 重复测量')).toBeVisible()
  expect(await page.locator('#middle').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
    1,
  )
})
