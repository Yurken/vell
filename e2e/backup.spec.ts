import { openSkill } from './openSkill'
import { test, expect, type Page } from '@playwright/test'
import { blankPaper as pdf } from './blankPaper'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const navigate = (page: Page, name: string) => page.locator('#left').getByText(name, { exact: true }).click()
async function backup(page: Page) {
  await openSkill(page, '备份与恢复')
  const download = page.waitForEvent('download')
  await button(page, '创建备份').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.vell$/)
  return readFile(await file.path())
}
async function choose(page: Page, buffer: Buffer) {
  await page
    .getByLabel('选择备份文件')
    .setInputFiles({ name: 'sample.vell', mimeType: 'application/octet-stream', buffer })
}

test('备份带走文稿和 PDF，在独立工作区中预览、恢复并重启', async ({ page, browser }) => {
  await page.goto('/')
  await page
    .locator('input[accept*="pdf"]')
    .setInputFiles({ name: '测试论文.pdf', mimeType: 'application/pdf', buffer: pdf() })
  await expect(page.locator('.rd-page canvas')).toBeVisible()
  await navigate(page, '写作')
  await page.getByLabel('段落正文').fill('离线备份的独立正文')
  const contents = await backup(page)
  const target = await browser.newPage()
  try {
    await target.goto(page.url())
    await openSkill(target, '备份与恢复')
    await choose(target, contents)
    await expect(target.getByRole('dialog')).toContainText('1 篇文献 · 0 份送审 PDF')
    await expect(target.locator('#left .proj')).toHaveText('我的研究')
    await button(target, '返回').click()
    await choose(target, contents)
    await button(target, '确认恢复为副本').click()
    await expect(target.locator('#left .proj')).toHaveText('我的研究（副本）')
    await target.reload()
    await navigate(target, '写作')
    await expect(target.getByLabel('段落正文')).toHaveValue('离线备份的独立正文')
    await target.locator('#left').getByText('测试论文', { exact: true }).click()
    await expect(target.locator('.rd-page canvas')).toBeVisible()
  } finally {
    await target.close()
  }
})

test('损坏备份和预览后的并发写入都不会覆盖现有数据', async ({ page, context }) => {
  await page.goto('/')
  const data = await backup(page)
  await choose(page, data.subarray(0, -1))
  await expect(page.getByRole('alert')).toContainText('校验失败')
  await choose(page, data)
  await expect(button(page, '确认恢复为副本')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/')
  await navigate(other, '写作')
  await other.getByLabel('段落正文').fill('另一窗口的最新稿件')
  await expect(other.locator('.save-state')).toHaveText('已保存到本机')
  await button(page, '确认恢复为副本').click()
  const preview = page.getByRole('dialog', { name: '恢复预览' })
  await expect(preview.getByRole('alert')).toContainText('另一窗口')
  await preview.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('另一窗口')
  await button(page, '处理冲突').click()
  await button(page, '载入本机版本').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByLabel('段落正文')).toHaveValue('另一窗口的最新稿件')
  await page.reload()
  await expect(page.getByLabel('段落正文')).toHaveValue('另一窗口的最新稿件')
  await expect(page.locator('#left .proj')).toHaveText('我的研究')
})

test('WebDAV 按次启用，凭据不进入备份，预览后才允许恢复', async ({ page }) => {
  await page.goto('/')
  await page.locator('#shell').waitFor()
  await page.evaluate(() => {
    let archive = '',
      attempts = 0
    const name = '1800000000000-' + 'a'.repeat(64) + '.vell'
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(
          command: string,
          args: { account: { password: string }; manifest: string; data: string; revision: number },
        ) {
          document.body.dataset.calls = (document.body.dataset.calls || '') + ' ' + command
          if (command === 'upload_webdav') {
            if (args.manifest.includes(args.account.password)) throw Error('凭据进入备份')
            archive = args.manifest
            return ++attempts === 1 ? null : name
          }
          if (command === 'list_webdav') return [name]
          if (command === 'preview_webdav') return archive
          if (command === 'restore_webdav') {
            if (args.data.includes(args.account.password)) throw Error('凭据进入工作区')
            // All subsequent app activity should keep using the isolated browser workspace.
            Object.assign(window, { isTauri: false })
            return args.revision + 1
          }
          throw Error('意外的宿主请求')
        },
      },
    })
  })
  await openSkill(page, '备份与恢复')
  const enable = page.getByLabel('本次使用 WebDAV')
  await expect(enable).not.toBeChecked()
  await enable.check()
  await page.getByLabel('HTTPS 目录').fill('https://fixture.invalid/dav/')
  await page.getByLabel('账号').fill('synthetic')
  await page.getByLabel('应用密码').fill('fixture-only')
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /.+/)
  await button(page, '上传备份…').click()
  await expect(page.getByText(/已上传至/)).toHaveCount(0)
  await button(page, '上传备份…').click()
  await expect(page.getByText(/已上传至/)).toBeVisible()
  await button(page, '查看远端备份').click()
  await page.getByRole('dialog').getByRole('button', { name: /预览/ }).click()
  await expect(button(page, '确认恢复为副本')).toBeVisible()
  await expect(page.locator('body')).not.toHaveAttribute('data-calls', /restore_webdav/)
  await button(page, '确认恢复为副本').click()
  await expect(page.locator('#left .proj')).toContainText('副本')
})

test('浏览器保留排版源稿导出，桌面预览只传结构化段落', async ({ page }) => {
  await page.goto('/')
  await navigate(page, '写作')
  await page.getByLabel('段落正文').fill('合成测试 42%')
  await button(page, '编译并预览').click()
  const preview = page.getByRole('region', { name: 'LaTeX 编译预览' })
  await expect(preview).toContainText('桌面版 Vell 和 TeX Live')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(page, '生成 PDF')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await button(page, '导出 TeX 源稿').click()
  expect(await readFile(await (await download).path(), 'utf8')).toContain('42\\%')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await page.evaluate((bytes) => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string, args: { draft: { blocks: { text: string }[] }; token: string }) {
          if (command === 'compile_draft') {
            document.body.dataset.compiles = String(Number(document.body.dataset.compiles ?? 0) + 1)
            if (args.draft.blocks[0].text !== '合成测试 42%' || 'source' in args.draft)
              throw Error('结构无效')
            return { token: 'proof', warnings: ['合成诊断'] }
          }
          if (command === 'read_compiled_pdf') return new Uint8Array(bytes).buffer
          if (command === 'save_compiled_pdf') return args.token === 'proof'
          throw Error('意外的宿主请求')
        },
      },
    })
  }, Array.from(pdf()))
  await button(page, '编译并预览').click()
  await expect(button(page, '生成 PDF')).toHaveCount(0)
  await expect(page.getByLabel('排版稿第 1 页')).toBeVisible()
  await expect(page.getByText('合成诊断')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-compiles', '1')
  await button(page, '编译并预览').press('Enter')
  await expect(page.getByLabel('排版稿第 1 页')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-compiles', '2')
  await button(page, '另存 PDF').click()
  await expect(page.getByText('PDF 已保存。')).toBeVisible()
})
