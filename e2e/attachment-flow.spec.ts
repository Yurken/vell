import { openSkill } from './openSkill'
import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
const title = '图 1　不同采样策略的误差'
const figure = (p: Page) => p.getByRole('img', { name: '实验插图 · 32x32.png' })
async function prepare(p: Page) {
  await p.goto('/')
  await nav(p, '实验')
  await button(p, '记录实验').click()
  const d = p.getByRole('dialog')
  await d.getByLabel('实验名称').fill('参数扫描')
  await d.getByLabel('参数').fill('n = 30')
  await d.getByLabel('结果').fill('3%')
  await d.getByLabel('运行日志').fill('private raw sample')
  await button(p, '保存记录').click()
  await button(p, '参数扫描').click()
  await p.getByLabel('选择实验附件').setInputFiles('src-tauri/icons/32x32.png')
  await button(p, '插图入稿 32x32.png').click()
  await expect(d.getByRole('img', { name: '32x32.png' })).toBeVisible()
  await d.getByLabel('图题').fill(title)
  await button(p, '插入图片').click()
  await expect(figure(p)).toBeVisible()
  await expect(p.getByLabel('段落正文')).toHaveValue(title)
}
async function download(p: Page, name: string) {
  const wait = p.waitForEvent('download')
  await button(p, name).click()
  const f = await wait
  return readFile(await f.path())
}
test('实验图入稿可回查，解除后备份仍携带稿件图片，恢复到独立工作区', async ({ page: p, browser }) => {
  await prepare(p)
  await button(p, '撤销插入').click()
  await expect(figure(p)).toHaveCount(0)
  await button(p, '重做编辑').click()
  await expect(figure(p)).toBeVisible()
  await p
    .locator('.manuscript')
    .getByRole('button', { name: /参数扫描/ })
    .click()
  await expect(button(p, '预览 32x32.png')).toBeVisible()
  await p.keyboard.press('Escape')
  await nav(p, '实验')
  await button(p, '参数扫描').click()
  await button(p, '解除关联 32x32.png').click()
  await button(p, '确认解除').click()
  await expect(button(p, '预览 32x32.png')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await nav(p, '写作')
  await expect(figure(p)).toBeVisible()
  await openSkill(p, '备份与恢复')
  const buffer = await download(p, '创建备份')
  const data = JSON.parse(buffer.subarray(43, 43 + buffer.readUInt32LE(7)).toString())
  expect(data.version).toBe(2)
  expect(data.files).toHaveLength(1)
  expect(data.files[0].kind).toBe('png')
  const target = await browser.newPage()
  try {
    await target.goto(p.url())
    await openSkill(target, '备份与恢复')
    await target
      .getByLabel('选择备份文件')
      .setInputFiles({ name: 'draft.vell', mimeType: 'application/octet-stream', buffer })
    await button(target, '确认恢复为副本').click()
    await expect(target.locator('#left .proj')).toContainText('副本')
    await target.reload()
    await nav(target, '写作')
    await expect(figure(target)).toBeVisible()
    await expect(target.getByLabel('段落正文')).toHaveValue(title)
  } finally {
    await target.close()
  }
})
test('Word 文稿保留插图和图题，不写入实验日志', async ({ page: p }) => {
  await prepare(p)
  await button(p, '导出文稿').click()
  const zip = unzipSync(await download(p, 'Word 文稿（.docx）'))
  const main = strFromU8(zip['word/document.xml'])
  expect(main).toContain('采样策略')
  expect(main).toContain('w:drawing')
  expect(main).not.toContain('private raw sample')
  const images = Object.keys(zip).filter((key) => key.startsWith('word/media/'))
  expect(images).toHaveLength(1)
  expect(zip[images[0]].slice(1, 4)).toEqual(new Uint8Array([80, 78, 71]))
})
test('搜索同名图片分别回到原实验和插图所在段落', async ({ page: p }) => {
  await prepare(p)
  const search = async () => {
    await p.keyboard.press('Control+k')
    const dialog = p.getByRole('dialog', { name: '搜索项目' })
    await dialog.getByRole('searchbox').fill('32x32.png')
    return dialog
  }
  let d = await search()
  await expect(d.getByRole('button', { name: /32x32.png.*实验附件/ })).toBeVisible()
  await expect(d.getByRole('button', { name: /32x32.png.*插图/ })).toBeVisible()
  await expect(d.getByLabel('查看片段')).toHaveCount(0)
  await d.getByRole('button', { name: /32x32.png.*实验附件/ }).click()
  await expect(button(p, '预览 32x32.png')).toBeVisible()
  await p.keyboard.press('Escape')
  await nav(p, '实验')
  d = await search()
  await d.getByRole('button', { name: /32x32.png.*插图/ }).click()
  await expect(figure(p)).toBeVisible()
  await expect(p.getByLabel('段落正文')).toBeFocused()
})
