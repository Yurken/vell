import { openSkill } from './openSkill'
import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { strFromU8, unzipSync } from 'fflate'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('dialog', { name: '导出研究资料' })
const nav = (page: Page, name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()

async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, '导出 ZIP').click()])
  const files = unzipSync(await readFile(await file.path()))
  const count = '共 ' + Object.keys(files).length + ' 个文件'
  await expect(panel(page)).toContainText(count)
  expect(strFromU8(files['README.md'])).toContain(count)
  const sums = Object.entries(files)
    .filter(([name]) => name !== 'SHA256SUMS')
    .map(([name, bytes]) => createHash('sha256').update(bytes).digest('hex') + '  ' + name + '\n')
    .join('')
  expect(strFromU8(files['SHA256SUMS'])).toBe(sums)
  return files
}

test('窄窗核对资料包范围，按勾选分别附标注、复现和原文，重新打开默认不附带', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  const words = page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' }).first()
  await words.selectText()
  await page.locator('.rd-selection').getByText('备注', { exact: true }).click()
  await page.getByLabel('备注', { exact: true }).fill('内部评注')
  await button(page, '保存标注').click()
  await nav(page, '实验')
  await button(page, '记录实验').click()
  const form = page.getByRole('dialog', { name: '记录实验' })
  await form.getByLabel('实验名称').fill('第一轮复测')
  await form.getByLabel('实验状态').selectOption('失败')
  await form.getByLabel('参数', { exact: true }).fill('测试环境参数')
  await form.getByLabel('失败原因').fill('提前退出')
  await form.getByLabel('中断前记录').fill('第一步临时值')
  await form.getByLabel('运行日志').fill('不会导出的日志')
  await button(page, '保存记录').click()
  await openSkill(page, '导出研究资料')
  const modal = panel(page)
  const pdfs = modal.getByLabel('附带 PDF 原件')
  const annotations = modal.getByLabel('文献标注与筛选记录')
  const details = modal.getByLabel('实验复现与失败记录')
  await page.setViewportSize({ width: 390, height: 720 })
  for (const item of [pdfs, annotations, details]) await expect(item).not.toBeChecked()
  const base = await download(page)
  expect(Object.keys(base).some((path) => path.startsWith('Papers/'))).toBe(false)
  const raw = Object.values(base)
    .map((bytes) => strFromU8(bytes))
    .join('\n')
  expect(raw).toContain('第一轮复测')
  expect(raw).not.toMatch(/测试环境参数|提前退出|第一步临时值|内部评注|不会导出的日志/)
  await annotations.check()
  const withMarks = await download(page)
  expect(strFromU8(withMarks['文献.json'])).toContain('内部评注')
  expect(withMarks['实验.json']).toEqual(base['实验.json'])
  await annotations.uncheck()
  await details.check()
  await pdfs.check()
  await expect(modal).toContainText('中断前记录')
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  const withRuns = await download(page)
  expect(Object.keys(withRuns).some((path) => path.startsWith('Papers/'))).toBe(true)
  expect(strFromU8(withRuns['文献.json'])).not.toContain('内部评注')
  expect(JSON.parse(strFromU8(withRuns['实验.json']))[0]).toMatchObject({
    result: '第一步临时值',
    failure: '提前退出',
    config: '测试环境参数',
  })
  expect(strFromU8(withRuns['实验.json'])).not.toContain('不会导出的日志')
  await page.keyboard.press('Escape')
  await openSkill(page, '导出研究资料')
  for (const item of [pdfs, annotations, details]) await expect(item).not.toBeChecked()
})
