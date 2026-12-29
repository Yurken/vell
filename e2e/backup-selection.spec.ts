import { test, expect, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { blankPaper } from './blankPaper'

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const checkbox = (p: Locator, name: string) => p.getByRole('checkbox', { name, exact: true })
const group = (p: Page, name: string) => p.getByRole('group', { name, exact: true })
const create = (p: Page) => button(p, '创建备份')
const apply = (p: Page) => button(p, '确认恢复为副本')
async function tools(page: Page) {
  await page.locator('#left .nav').filter({ hasText: '工具' }).first().click()
}
async function addPaper(p: Page, tag: string) {
  await p
    .locator('input[accept*="pdf"]')
    .setInputFiles({ name: tag + '.pdf', mimeType: 'application/pdf', buffer: blankPaper(tag) })
  await expect(p.locator('.rd-page canvas').first()).toBeVisible()
  await expect(p.locator('.save-state')).toHaveText('已保存到本机')
}
async function createProject(p: Page) {
  await p.locator('#left .proj').click()
  await p.getByRole('dialog').getByLabel('项目名称', { exact: true }).fill('仅限本机')
  await button(p.getByRole('dialog'), '新建项目').click()
  await expect(p.locator('#left .proj')).toHaveText('仅限本机')
}
async function save(p: Page) {
  const event = p.waitForEvent('download')
  await create(p).click()
  const file = await event
  const raw = await readFile(await file.path())
  return { raw, manifest: JSON.parse(raw.subarray(43, 43 + raw.readUInt32LE(7)).toString()) }
}
const choose = (p: Page, buffer: Buffer) =>
  p
    .getByLabel('选择备份文件')
    .setInputFiles({ name: 'study.vell', mimeType: 'application/octet-stream', buffer })
function stored(p: Page) {
  return p.evaluate(
    () =>
      new Promise<IDBValidKey[]>((resolve, reject) => {
        const connection = indexedDB.open('vell-local', 1)
        connection.onerror = () => reject(connection.error)
        connection.onsuccess = () => {
          const db = connection.result
          const ids = db.transaction('papers').objectStore('papers').getAllKeys()
          ids.onsuccess = () => resolve(ids.result)
          ids.onerror = () => reject(ids.error)
          db.close()
        }
      }),
  )
}

test('项目备份与恢复分开选择，未选文献既不导出也不落库', async ({ page, browser }) => {
  await page.goto('/')
  await addPaper(page, 'paper-a')
  await createProject(page)
  await addPaper(page, 'private-b')
  await tools(page)
  await button(page, '备份与恢复').click()
  const scope = group(page, '备份项目')
  await button(scope, '取消全选').click()
  await expect(create(page)).toBeDisabled()
  await expect(button(page, '选择备份')).toBeEnabled()
  await checkbox(scope, '我的研究').check()
  const { raw, manifest } = await save(page)
  expect(manifest.projects).toHaveLength(1)
  expect(manifest.active).toBe(manifest.projects[0].id)
  expect(manifest.files).toHaveLength(1)
  expect(raw.toString()).not.toMatch(/private-b|仅限本机/)
  await button(scope, '全选').click()
  const all = await save(page)
  expect(all.manifest.projects).toHaveLength(2)
  expect(all.manifest.files).toHaveLength(2)
  await checkbox(scope, '我的研究').uncheck()
  await choose(page, all.raw)
  const copy = group(page, '恢复项目')
  await expect(copy.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await button(copy, '取消全选').click()
  await expect(apply(page)).toBeDisabled()
  await button(page, '返回').click()
  await expect(checkbox(scope, '我的研究')).not.toBeChecked()
  await expect(checkbox(scope, '仅限本机')).toBeChecked()
  const target = await browser.newPage()
  try {
    await target.goto(page.url())
    await tools(target)
    await button(target, '备份与恢复').click()
    await choose(target, all.raw)
    const restore = group(target, '恢复项目')
    await checkbox(restore, '仅限本机').uncheck()
    await expect(restore).toContainText('已选 1 / 2')
    await expect(restore.locator('label').filter({ hasText: '我的研究（副本）' })).toContainText('恢复后打开')
    expect(await stored(target)).toEqual([])
    await apply(target).click()
    await expect(target.locator('#left .proj')).toHaveText('我的研究（副本）')
    await target.reload()
    await expect(target.locator('#left .proj')).toHaveText('我的研究（副本）')
    expect(await stored(target)).toEqual([manifest.files[0].id])
    await expect(target.locator('.rd-page canvas')).toBeVisible()
    await target.locator('#left .proj').click()
    await expect(target.getByRole('dialog')).not.toContainText('仅限本机')
  } finally {
    await target.close()
  }
})

test('WebDAV 上传沿用勾选，空选时仍能查看备份并按原项目序号恢复', async ({ page }) => {
  await page.goto('/')
  await createProject(page)
  await tools(page)
  await page.evaluate(() => {
    let archive = ''
    const name = '1800000000000-' + 'b'.repeat(64) + '.vell'
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(
          action: string,
          args: { manifest: string; projectIndices: number[]; revision: number; data: string },
        ) {
          const ui = document.body.dataset
          if (action === 'upload_webdav') {
            const incoming = JSON.parse(args.manifest)
            ui.count = String(incoming.projects.length)
            if (incoming.projects.length === 2) archive = args.manifest
            return name
          }
          if (action === 'list_webdav') return [name]
          if (action === 'preview_webdav') return archive
          if (action === 'restore_webdav') {
            ui.restored = JSON.stringify(args.projectIndices)
            ui.projects = String(JSON.parse(args.data).projects.length)
            Object.assign(window, { isTauri: false })
            return args.revision + 1
          }
          throw Error('意外调用')
        },
      },
    })
  })
  await button(page, '备份与恢复').click()
  const scope = group(page, '备份项目')
  await page.getByLabel('本次使用 WebDAV').check()
  await page.getByLabel('HTTPS 目录').fill('https://fixture.invalid/dav/')
  await page.getByLabel('账号').fill('demo')
  await page.getByLabel('应用密码').fill('test-only')
  const upload = button(page, '上传备份…')
  const body = page.locator('body')
  await upload.click()
  await expect(body).toHaveAttribute('data-count', '2')
  await checkbox(scope, '我的研究').uncheck()
  await upload.click()
  await expect(body).toHaveAttribute('data-count', '1')
  await checkbox(scope, '仅限本机').uncheck()
  await expect(upload).toBeDisabled()
  await button(page, '查看远端备份').click()
  await page.getByRole('dialog').getByRole('button', { name: /预览/ }).click()
  await checkbox(group(page, '恢复项目'), '仅限本机（副本）').uncheck()
  await apply(page).click()
  await expect(body).toHaveAttribute('data-restored', '[1]')
  await expect(body).toHaveAttribute('data-projects', '3')
  await expect(page.locator('#left .proj')).toHaveText('我的研究（副本）')
})
