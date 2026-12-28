import { expect, test, type Page } from '@playwright/test'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('#left .nav').filter({ hasText: '文献库' }).first().click()
  await button(page, '导入文件夹').click()
  await expect(button(page, '选择文件夹')).toBeVisible()
})
test('整批导入可先挑选，重名原件共用，保留目录结构和失败清单', async ({ page }, info) => {
  const dir = info.outputPath('阅读')
  for (const sub of ['统计', '方法', '略过']) {
    await mkdir(join(dir, sub), { recursive: true })
    await copyFile('docs/vell-research-plan.pdf', join(dir, sub, '研究.pdf'))
  }
  await writeFile(join(dir, '残缺.pdf'), 'incomplete')
  await page.locator('input[webkitdirectory]').setInputFiles(dir)
  const filter = page.getByLabel('筛选文件')
  await filter.fill('略过')
  await page.getByLabel('全选匹配项').uncheck()
  await filter.clear()
  await expect(page.getByLabel('略过/研究.pdf')).not.toBeChecked()
  await page.getByLabel('以文件夹名建立主题').check()
  await button(page, '导入所选').click()
  const dialog = page.getByRole('dialog', { name: '导入文件夹' })
  await expect(dialog).toContainText('新增 1 篇')
  await expect(dialog).toContainText('已存在 1 份')
  await expect(dialog).toContainText('失败 1 份')
  await expect(dialog).toContainText('残缺.pdf')
  await button(page, '完成').click()
  await expect(button(page, '文献主题')).toContainText('阅读')
  await expect(page.locator('.lib-entry')).toHaveCount(1)
  await button(page, '文献主题').click()
  await expect(page.getByRole('dialog')).toContainText('统计')
  await expect(page.getByRole('dialog')).toContainText('方法')
  await expect(page.getByRole('dialog')).not.toContainText('略过')
  await page.keyboard.press('Escape')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('.lib-entry')).toHaveCount(1)
})
test('模拟桌面目录授权，失败后重选仅勾选未处理项，关闭立即释放', async ({ page }) => {
  await page.evaluate(() => {
    let n = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (name: string, args: { token: string; id: string }) => {
          if (name === 'choose_pdf_folder')
            return {
              name: '样本',
              token: 'grant' + ++n,
              entries: [
                { id: 'A', relative: 'one.pdf', size: 131 },
                { id: 'B', relative: 'two.pdf', size: 132 },
              ],
              skipped: 3,
              truncated: true,
            }
          if (name === 'release_pdf_folder') {
            sessionStorage.setItem(args.token, 'released')
            return
          }
          if (name === 'import_folder_pdf') {
            if (args.id === 'B') throw Error('原件已更改')
            return { id: 'f'.repeat(64), name: 'one.pdf', size: 131 }
          }
          if (name === 'save_workspace') return 44
          throw Error(name)
        },
      },
    })
  })
  await button(page, '选择文件夹').click()
  await expect(page.getByRole('dialog')).toContainText('仅显示部分文件')
  await button(page, '导入所选').click()
  await expect(page.getByRole('dialog')).toContainText('原件已更改')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('grant1'))).toBe('released')
  await button(page, '重新选择并重试').click()
  await expect(page.getByLabel('two.pdf')).toBeChecked()
  await expect(page.getByLabel('one.pdf')).not.toBeChecked()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('grant2'))).toBe('released')
})
