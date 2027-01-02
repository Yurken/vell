import { test, expect, type Page } from '@playwright/test'
import { expectNote } from './noteEditor'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: '框选标注' })
const index = (page: Page) => page.getByRole('dialog', { name: '图表目录' })
const caption = 'Figure 2. Gray values by group'
const alternate = 'Table 5. Validation sample'
const manual = 'Control cohort without adjustment.'

// Three self-contained PDF pages: prose references, actual captions and a scan.
function fixture() {
  const pages = [
    [manual, 'Table 5 lists the results.', 'Fig. 4 shows details.'],
    [caption, alternate, 'Figure 2 shows the sample.'],
    [],
  ]
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const rows of pages) {
    const stream =
      '0.3 0.4 0.7 rg 75 165 150 75 re f\n0 g\n' +
      rows.map((line, i) => 'BT /F1 10 Tf 40 ' + (135 - i * 20) + ' Td (' + line + ') Tj ET\n').join('')
    objects.push(
      '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /MediaBox [0 0 300 300] /Contents ' +
        (objects.length + 2) +
        ' 0 R >>',
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
    )
  }
  let pdf = '%PDF-1.4\n'
  const entries = ['0000000000 65535 f ']
  for (const [i, body] of objects.entries()) {
    entries.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += i + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 ' +
    entries.length +
    '\n' +
    entries.join('\n') +
    '\ntrailer\n<< /Size ' +
    entries.length +
    ' /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name: 'captions.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}

async function draw(page: Page, n: number) {
  const surface = page.locator('.rd-sheet[data-page="' + n + '"] .rd-draw')
  await expect(surface).toBeVisible()
  const box = await surface.boundingBox()
  if (!box) throw Error('未显示框选层')
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.45, { steps: 8 })
  await page.mouse.up()
  await expect(dialog(page).getByLabel('框选预览')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(fixture())
  await expect(page.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
})

test('候选题注仅供核对，双页框选图表后经笔记、文稿和刷新仍定位整图和文字', async ({ page }) => {
  await button(page, '双页阅读').click()
  await button(page, '标注工具').click()
  await button(page, '图表目录').click()
  await expect(index(page).locator('.rd-index-entry')).toHaveCount(2)
  // The index must not collapse a spread and replace its drawing surface on close.
  await expect(page.locator('.rd-book')).toHaveAttribute('data-spread', 'true')
  await expect(index(page)).not.toContainText('shows')
  await index(page).getByLabel('搜索图表题注').fill('Gray')
  await button(page, '框选图表').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('2')
  await expect(page.locator('.rd-draw')).toHaveCount(1)
  await button(page, '取消框选').click()
  await expect(page.locator('.rd-annotation')).toHaveCount(0)
  await button(page, '图表目录').click()
  await index(page).getByText(caption).click()
  await expect(page.locator('.rd-marks span')).toHaveCount(1)
  await button(page, '图表目录').click()
  await index(page).locator('.rd-index-entry').filter({ hasText: caption }).getByText('框选图表').click()
  await draw(page, 2)
  await expect(dialog(page)).toContainText(caption)
  await dialog(page).getByLabel('备注', { exact: true }).fill('检查对照组')
  await button(page, '存为笔记').click()
  await expect(page.locator('.rd-area')).toHaveCount(1)
  await page.locator('#left .nav').filter({ hasText: '笔记' }).first().click()
  await expectNote(page, caption + '\n\n检查对照组')
  await button(page, '查看原图').click()
  await expect(page.locator('.nt-source img')).toBeVisible()
  await page.locator('.nt-source .cite').click()
  await expect(page.locator('.rd-marks span')).toHaveCount(2)
  await expect(page.locator('.rd-pagenum')).toHaveValue('2')
  await button(page, '标注工具').click()
  await button(page, '图表目录').click()
  await expect(index(page).locator('.rd-index-entry')).toHaveCount(2)
  await button(page, '编辑图表').click()
  await dialog(page).getByRole('button', { name: '用于文稿' }).click()
  await expect(page.getByLabel('附上框选图片')).toBeChecked()
  await expect(page.getByLabel('段落预览')).toHaveValue(caption + '\n\n检查对照组')
  await button(page, '插入段落与引用').click()
  await expect(page.locator('.paragraph img')).toBeVisible()
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('.paragraph img')).toBeVisible()
  await page.locator('.paragraph .cite').click()
  await expect(page.locator('.rd-marks span')).toHaveCount(2)
  await expect(page.locator('.rd-pagenum')).toHaveValue('2')
  await expect(page.locator('.rd-area')).toHaveCount(1)
})

test('人工选句可关联未编号题注，改配与解除不会覆盖既有笔记，图像页不虚构题注', async ({ page }) => {
  await page.locator('.rd-text span').filter({ hasText: manual }).selectText()
  await button(page, '关联图表').click()
  await draw(page, 1)
  await expect(dialog(page)).toContainText(manual)
  await button(page, '存为笔记').click()
  await page.locator('.rd-annotation button').click()
  await button(page, '更换题注').click()
  const query = page.getByLabel('查找本页题注')
  await query.fill('不存在的内容')
  await expect(dialog(page)).toContainText('本页未找到原文')
  await query.fill('COHORT')
  await dialog(page).locator('.rd-caption-option').click()
  await expect(dialog(page).locator('.rd-caption-picker blockquote')).toHaveText('cohort')
  await button(page, '保存标注').click()
  await expect(page.locator('.rd-area')).toHaveCount(1)
  await button(page, '图表目录').click()
  await expect(index(page)).toContainText('已关联')
  await button(page, '编辑图表').click()
  await button(page, '解除题注关联').click()
  await button(page, '保存标注').click()
  await page.locator('.rd-annotation button').click()
  await expect(dialog(page).locator('.rd-caption-picker blockquote')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await button(page, '下一页').click()
  await button(page, '框选').click()
  await draw(page, 2)
  await button(page, '关联题注').click()
  await dialog(page).getByText(alternate).click()
  await expect(dialog(page).locator('.rd-caption-picker blockquote')).toHaveText(alternate)
  await button(page, '保存标注').click()
  await button(page, '下一页').click()
  await expect(page.locator('.rd-root')).toContainText('本页没有可选文字')
  await button(page, '框选').click()
  await draw(page, 3)
  await expect(dialog(page).getByText('关联题注')).toHaveCount(0)
  await expect(dialog(page).getByLabel('备注', { exact: true })).toHaveValue('')
  await page.keyboard.press('Escape')
  await page.locator('#left .nav').filter({ hasText: '笔记' }).first().click()
  await expectNote(page, manual)
  await page.locator('.nt-source .cite').click()
  await expect(page.locator('.rd-marks span')).toHaveCount(2)
})
