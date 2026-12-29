import { expect, test, type Page } from '@playwright/test'

const unique = 'Unique matched sentence'
const repeated = 'Repeated observation'
const changed = 'Measured count 285'
const note = '保留人工备注'
const paragraph = '人工修订后的结论'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const words = (page: Page, text: string) => page.locator('.rd-text span').filter({ hasText: text }).first()
const library = (page: Page) => page.locator('#left .nav').filter({ hasText: '文献库' }).first().click()
const row = (page: Page, name: string) =>
  page.locator('.lib-entry').filter({ has: page.locator('.lib-open').filter({ hasText: name }) })
const review = (page: Page) => page.getByRole('dialog', { name: '核对版本', exact: true })
const fileInput = (page: Page) => page.locator('input[type=file][accept*="pdf" i]')

function file(name: string, pages: string[][]) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' +
      pages.map((_, i) => 4 + i * 2 + ' 0 R').join(' ') +
      '] /Count ' +
      pages.length +
      ' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const lines of pages) {
    const text =
      'BT /F1 14 Tf 20 370 Td ' + lines.map((line) => '(' + line + ') Tj').join(' 0 -30 Td ') + ' ET\n'
    objects.push(
      '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /MediaBox [0 0 390 410] /Contents ' +
        (objects.length + 2) +
        ' 0 R >>',
      '<< /Length ' + text.length + ' >>\nstream\n' + text + 'endstream',
    )
  }
  let pdf = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, body] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += i + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 ' +
    offsets.length +
    '\n' +
    offsets.join('\n') +
    '\ntrailer\n<< /Size ' +
    offsets.length +
    ' /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}

async function openReview(page: Page, pages: string[][]) {
  await fileInput(page).setInputFiles(file('revised.pdf', pages))
  await expect(page.locator('.rd-sheet[aria-current=page] .rd-text')).toContainText(pages[0][0])
  await library(page)
  await button(page, '文献查重').click()
  await button(page, '管理 PDF 版本').click()
  await button(page, '关联版本').click()
  const old = row(page, 'original')
  await old.getByText('相关版本 · 1').click()
  await old.getByRole('button', { name: '核对版本' }).click()
  await expect(review(page)).toContainText('旧版 · original.pdf')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await fileInput(page).setInputFiles(file('original.pdf', [[unique, repeated, changed]]))
  await words(page, unique).selectText()
  await button(page, '下划线').click()
  await page.locator('.rd-annotation button').click()
  await page.getByLabel('备注', { exact: true }).fill(note)
  await button(page, '保存标注').click()
})

test('两版 PDF 单句移页，核准后复制标注和补充文稿出处，旧版和人工正文仍可回查', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://')) requests.push(request.url())
  })
  await words(page, unique).selectText()
  await page.locator('.rd-popup').getByText('用于文稿', { exact: true }).click()
  await page.getByLabel('段落预览').fill(paragraph)
  await button(page, '插入段落与引用').click()
  await expect(page.locator('.paragraph .cite')).toContainText('第 1 页')
  await openReview(page, [
    ['Revised introduction', repeated],
    ['Updated text', unique, repeated],
  ])
  const modal = review(page)
  await expect(modal).toContainText('新版全文仅匹配一处')
  await expect(modal.locator('.vr-list button')).toHaveCount(1)
  await expect(modal.locator('.vr-list')).toContainText('标注、当前文稿')
  await expect(modal.locator('.rd-marks span')).toHaveCount(2)
  await expect(modal.getByLabel('旧版原文')).toContainText('第 1 页')
  await expect(modal.getByLabel('新版原文')).toContainText('第 2 页')
  await button(page, '复制标注').click()
  await expect(page.getByRole('dialog', { name: '复制标注到新版？' })).toContainText(note)
  await button(page, '取消').click()
  await button(page, '复制标注').click()
  await button(page, '确认复制').click()
  await expect(modal).toContainText('新版此处已有标注')
  await button(page, '补充新版引用').click()
  await button(page, '确认补充').click()
  await expect(modal).toContainText('本段已引用新版此处')
  await expect(modal).toContainText('已补充新版引用')
  await modal.getByRole('button', { name: new RegExp(paragraph) }).click()
  await expect(page.locator('.paragraph .cite')).toHaveCount(2)
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('.paragraph').filter({ hasText: paragraph })).toHaveCount(1)
  for (const [i, n] of [1, 2].entries()) {
    if (i) await page.locator('#left .nav').filter({ hasText: '写作' }).first().click()
    const cite = page.locator('.paragraph .cite').nth(i)
    await expect(cite).toContainText('第 ' + n + ' 页')
    await cite.click()
    await expect(page.locator('.rd-pagenum')).toHaveValue(String(n))
    await expect(page.locator('.rd-marks span').first()).toBeVisible()
    await expect(page.locator('.rd-annotation')).toHaveAttribute('data-shape', 'underline')
    await expect(page.locator('.rd-annotation button')).toHaveAttribute('title', note)
  }
  expect(requests).toEqual([])
})

test('重复原句、变动数字不推荐迁移，窄窗手动核对和交换版本均不写入', async ({ page }) => {
  for (const text of [repeated, changed]) {
    await words(page, text).selectText()
    await button(page, '高亮').click()
  }
  await openReview(page, [
    ['New introduction', repeated],
    ['Measured count 286', unique, repeated],
  ])
  const modal = review(page)
  await expect(modal).toContainText('新版全文仅匹配一处')
  await page.setViewportSize({ width: 690, height: 660 })
  await modal.locator('.vr-list').getByText(repeated).click()
  await expect(modal).toContainText('新版有多处相同原句')
  await expect(button(page, '复制标注')).toHaveCount(0)
  await button(page, '新版下一页').click()
  await expect(modal.getByLabel('新版原文')).toContainText('Measured count 286')
  await modal.locator('.vr-list').getByText(changed).click()
  await expect(modal).toContainText('新版未找到相同原句')
  await expect(button(page, '复制标注')).toHaveCount(0)
  await button(page, '交换版本').click()
  await expect(modal).toContainText('旧版 · revised.pdf')
  await expect(modal).toContainText('暂无标注或引用')
  await expect(modal.getByLabel('旧版原文')).toContainText('New introduction')
  await expect(modal.getByLabel('新版原文')).toContainText(changed)
  expect(await modal.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(2)
})

test('新版含无文字页或原件校验失败，引用清单仍可核对且只能查看', async ({ page }) => {
  await openReview(page, [[unique], []])
  const modal = review(page)
  await expect(modal).toContainText('新版第 2 页没有可选文字')
  await expect(modal).toContainText(note)
  await expect(button(page, '复制标注')).toHaveCount(0)
  await modal.getByRole('button', { name: '关闭' }).click()
  // Alter the test PDFs without changing their byte lengths.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('vell-local')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('papers', 'readwrite')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
          const req = tx.objectStore('papers').openCursor()
          req.onsuccess = () => {
            const cursor = req.result
            if (!cursor) return
            const bytes = cursor.value as Uint8Array
            bytes[0] ^= 1
            cursor.update(bytes)
            cursor.continue()
          }
        }
      }),
  )
  await row(page, 'original').getByRole('button', { name: '核对版本' }).click()
  await expect(modal).toContainText('文件校验失败')
  await expect(modal).toContainText(note)
  await expect(button(page, '复制标注')).toHaveCount(0)
})
