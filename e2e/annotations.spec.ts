import { test, expect, type Page } from '@playwright/test'
import { expectNote } from './noteEditor'
import { resolve } from 'node:path'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const reader = (page: Page) => page.getByLabel('PDF 阅读器')
const save = async (page: Page) => expect(page.locator('#left .save-state')).toHaveText('已保存到本机')

// A drawing-only PDF, without a text layer or an external fixture.
function drawing() {
  const stream = '0.9 0.9 0.9 rg 50 125 200 120 re f\n0.2 0.3 0.6 rg 75 145 150 65 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 300 300] /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ]
  let pdf = '%PDF-1.4\n'
  const entries = ['0000000000 65535 f ']
  for (const [index, body] of objects.entries()) {
    entries.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += index + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 5\n' +
    entries.join('\n') +
    '\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name: 'drawing.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}

test('缩略图导航、文字高亮、撤销、备注与摘录重启恢复', async ({ page }) => {
  await page.goto('/')
  await button(page, '暗色').click()
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(resolve('docs/vell-research-plan.pdf'))
  await button(page, '页面缩略图').click()
  const dialog = page.getByRole('dialog', { name: '页面缩略图' })
  await expect(dialog.locator('canvas')).toHaveCount(9)
  await expect(dialog.locator('canvas').first()).toHaveCSS('filter', 'none')
  await dialog.getByRole('button', { name: '第 7 页' }).click()
  const quote = '按需询问时间范围或筛选标准，'
  const words = reader(page).locator('.rd-text span').filter({ hasText: quote })
  await words.selectText()
  await page.locator('.rd-selection').getByText('高亮').click()
  const mark = page.locator('.rd-annotation span').first()
  await expect(mark).toBeVisible()
  await button(page, '标注工具').click()
  await button(page, '撤销标注').click()
  await expect(mark).toHaveCount(0)
  await words.selectText()
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await expect(page.locator('.rd-excerpt span').first()).toBeVisible()
  await words.selectText()
  await page.locator('.rd-selection').getByText('备注', { exact: true }).click()
  await page.getByLabel('备注', { exact: true }).fill('保留明确的范围。')
  await button(page, '保存标注').click()
  await expect(mark).toBeVisible()
  await save(page)
  await page.reload()
  await expect(mark).toBeVisible()
  await page.getByRole('button', { name: /编辑标注 · 保留明确/ }).click()
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('保留明确的范围。')
  await button(page, '删除标注').click()
  await expect(mark).toHaveCount(0)
  await expect(page.locator('.rd-excerpt span').first()).toBeVisible()
})

test('无文字页框选及备注到笔记、文稿，缩放和重新打开后可回到框选区', async ({ page }) => {
  await page.goto('/')
  await button(page, '暗色').click()
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(drawing())
  await expect(reader(page)).toContainText('本页没有可选文字')
  await button(page, '标注工具').click()
  await button(page, '框选').click()
  const canvas = await page.locator('.rd-draw').boundingBox()
  if (!canvas) throw Error('无法读取 PDF 画布')
  await page.mouse.move(canvas.x + canvas.width * 0.25, canvas.y + canvas.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(canvas.x + canvas.width * 0.75, canvas.y + canvas.height * 0.52, { steps: 10 })
  await page.mouse.up()
  const dialog = page.getByRole('dialog', { name: '框选标注' })
  await expect(dialog.locator('canvas')).toBeVisible()
  await expect(dialog.locator('canvas')).toHaveCSS('filter', 'none')
  const note = '图中蓝色矩形的位置。'
  await dialog.getByLabel('备注').fill(note)
  await dialog.getByRole('button', { name: '存为笔记' }).click()
  const region = page.locator('.rd-area').first()
  await expect(region).toBeVisible()
  await expect(page.locator('#left .nav').filter({ hasText: '笔记' }).locator('.count')).toHaveText('1')
  await button(page, '放大').click()
  const fraction = () =>
    region.evaluate(
      (el) => el.getBoundingClientRect().width / el.closest('.rd-sheet')!.getBoundingClientRect().width,
    )
  await expect.poll(fraction).toBeCloseTo(0.5, 2)
  await save(page)
  await page.reload()
  await expect(region).toBeVisible()
  await expect.poll(fraction).toBeCloseTo(0.5, 2)
  await button(page, '编辑标注 · ' + note).click()
  await dialog.getByRole('button', { name: '用于文稿' }).click()
  await expect(page.getByLabel('段落预览')).toHaveValue(note)
  await button(page, '插入段落与引用').click()
  const source = page.locator('.paragraph .cite')
  await expect(source).toContainText('第 1 页')
  await source.click()
  await expect(page.locator('.rd-marks span')).toBeInViewport()
  await page.locator('#left').getByRole('button', { name: /^笔记/ }).click()
  await expectNote(page, note)
  await page.locator('.nt-source .cite').click()
  await expect(page.locator('.rd-marks span')).toBeInViewport()
})
