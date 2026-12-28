import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const report = resolve('docs/vell-research-plan.pdf')

async function openPreview(page: Page) {
  await page.goto('/')
  await page.locator('#left').getByText('工具', { exact: true }).click()
  await page.getByRole('button', { name: '临时阅读', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '临时阅读' })
  await expect(dialog).toBeVisible()
  return dialog
}

async function paperCount(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('vell-local')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const count = db.transaction('papers').objectStore('papers').count()
          count.onsuccess = () => resolve(count.result)
          count.onerror = () => reject(count.error)
          db.close()
        }
      }),
  )
}

test('临时阅读支持翻页、缩放和查找，关闭与重启均不留原件', async ({ page }) => {
  const preview = await openPreview(page)
  await preview.getByLabel('选择临时 PDF').setInputFiles(report)
  await expect(preview.locator('canvas')).toBeVisible()
  await preview.getByRole('button', { name: '下一页', exact: true }).click()
  await expect(preview.getByLabel('页码')).toHaveValue('2')
  await preview.getByRole('button', { name: '放大', exact: true }).click()
  await expect(preview.getByText('110%')).toBeVisible()
  await preview.getByRole('button', { name: '查找文内文字' }).click()
  await preview.getByLabel('查找原文').fill('按需询问时间范围或筛选标准')
  await expect(preview.getByLabel('页码')).toHaveValue('7')
  await expect(preview.locator('.rd-marks span').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(preview).toBeVisible()
  expect(await paperCount(page)).toBe(0)
  await preview.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(preview).toHaveCount(0)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('#left')).toBeVisible()
  expect(await paperCount(page)).toBe(0)
  await expect(page.getByText('vell-research-plan.pdf')).toHaveCount(0)
})

test('仅保留有效 PDF，导入与重启后恢复临时阅读页码和缩放', async ({ page }) => {
  const preview = await openPreview(page)
  const input = preview.getByLabel('选择临时 PDF')
  await input.setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('bad') })
  await expect(preview.getByRole('alert')).toContainText('PDF')
  await expect(preview.getByRole('button', { name: '保留到项目' })).toHaveCount(0)
  await input.setInputFiles(report)
  await expect(preview.locator('canvas')).toBeVisible()
  expect(await paperCount(page)).toBe(0)
  await preview.getByLabel('页码').fill('7')
  await preview.getByLabel('页码').press('Enter')
  await preview.getByRole('button', { name: '放大', exact: true }).click()
  await expect(preview.getByLabel('页码')).toHaveValue('7')
  await expect(preview.locator('.rd-scale')).toHaveText('110%')
  await preview.getByRole('button', { name: '保留到项目' }).click()
  await expect(preview).toHaveCount(0)
  await expect(page.locator('#middle .rd-page canvas')).toBeVisible()
  await expect(page.locator('#middle').getByLabel('页码', { exact: true })).toHaveValue('7')
  await expect(page.locator('#middle .rd-scale')).toHaveText('110%')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  expect(await paperCount(page)).toBe(1)
  await page.reload()
  await expect(page.locator('#middle .rd-page canvas')).toBeVisible()
  await expect(page.locator('#middle').getByLabel('页码', { exact: true })).toHaveValue('7')
  await expect(page.locator('#middle .rd-scale')).toHaveText('110%')
})

test('空白工作台拖入首份 PDF 只预览，可在保留时新建项目或选已有项目', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('开始写作')).toBeVisible()
  await page.evaluate(
    (raw) => {
      const data = new DataTransfer()
      const direct = Uint8Array.from(atob(raw), (x) => x.charCodeAt(0))
      const sample = new File([direct], 'first.pdf', { type: 'application/pdf' })
      data.items.add(sample)
      for (const type of ['dragover', 'drop'])
        window.dispatchEvent(new DragEvent(type, { dataTransfer: data, cancelable: true, bubbles: true }))
    },
    (await readFile(report)).toString('base64'),
  )
  const modal = page.getByRole('dialog', { name: '临时阅读' })
  await expect(modal.locator('canvas')).toBeVisible()
  expect(await paperCount(page)).toBe(0)
  await modal.getByLabel('目标项目').selectOption('')
  await modal.getByLabel('新项目名称').fill('项目乙')
  await modal.getByLabel('页码').fill('4')
  await modal.getByLabel('页码').press('Enter')
  await modal.getByRole('button', { name: '保留到项目' }).click()
  await expect(page.locator('.proj')).toContainText('项目乙')
  const current = page.locator('#middle').getByLabel('页码', { exact: true })
  await expect(current).toHaveValue('4')
  await page.locator('#left').getByText('工具', { exact: true }).click()
  await page.getByRole('button', { name: '临时阅读', exact: true }).click()
  await modal.getByLabel('选择临时 PDF').setInputFiles(report)
  await expect(modal.locator('canvas')).toBeVisible()
  await modal.getByLabel('目标项目').selectOption({ label: '我的研究' })
  await modal.getByLabel('页码').fill('2')
  await modal.getByLabel('页码').press('Enter')
  await modal.getByRole('button', { name: '保留到项目' }).click()
  await expect(page.locator('.proj')).toContainText('我的研究')
  await expect(current).toHaveValue('2')
  expect(await paperCount(page)).toBe(1)
  await page.locator('.proj').click()
  await page.getByRole('dialog').getByText('项目乙').click()
  await expect(page.getByRole('button', { name: '临时阅读', exact: true })).toBeVisible()
  await page.locator('.tabs').getByRole('button', { name: 'first', exact: true }).click()
  await expect(current).toHaveValue('4')
})
