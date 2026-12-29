import { test, expect, type Page } from '@playwright/test'
import { expectNote, fillNote } from './noteEditor'
const action = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const start = async (page: Page) => {
  await page.goto('/')
  await expect(page.getByText('开始写作')).toBeVisible()
  await page.keyboard.press('Alt+Shift+v')
  await action(page, '网页摘录')
}
test('离线摘录 HTML 只提取文字，编辑后原句可从文稿和证据关系回看', async ({ page }) => {
  const embeds: string[] = []
  await page.route('https://untrusted.example/**', async (r) => {
    embeds.push(r.request().url())
    await r.abort()
  })
  await start(page)
  const html =
    '<meta name=citation_title content="实验设计"><link rel=canonical href="https://untrusted.example/docs?track=123"><article><p>控制变量。</p><p>条件与误差记录。</p><script>document.title="unsafe"</script><img src="https://untrusted.example/secret"><iframe src="https://untrusted.example/steal"></iframe></article>'
  await page
    .getByLabel('本地网页')
    .setInputFiles({ name: 'test.html', mimeType: 'text/html', buffer: Buffer.from(html) })
  const content = page.getByLabel('网页正文')
  await expect(content).toHaveValue('控制变量。\n\n条件与误差记录。')
  await expect(page.getByLabel('来源网址')).toHaveValue('https://untrusted.example/docs')
  await content.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 5))
  await action(page, '只保留选区')
  await action(page, '存为笔记')
  await expectNote(page, '控制变量。')
  await fillNote(page, '三组实验控制相同变量。')
  await page.locator('.nt-editor').getByRole('button', { name: '用于文稿' }).click()
  await action(page, '插入段落与引用')
  const block = page.locator('.paragraph')
  await block.getByRole('button', { name: '网页 · 实验设计' }).click()
  await expect(page.getByRole('dialog', { name: '网页来源' }).locator('blockquote')).toHaveText('控制变量。')
  await page.keyboard.press('Escape')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.getByLabel('段落正文')).toHaveValue('三组实验控制相同变量。')
  await page.locator('#left .nav').filter({ hasText: '证据' }).click()
  await expect(page.locator('.rel-item').getByText('网页 · 实验设计')).toHaveCount(2)
  expect(embeds).toEqual([])
  await expect(page).not.toHaveTitle('unsafe')
})
test('粘贴摘录仅在有效公开网址和标题齐备后保存', async ({ page }) => {
  await start(page)
  await page.getByLabel('页面标题').fill('补充资料')
  await page.getByLabel('网页正文').fill('数据说明')
  const input = page.getByLabel('来源网址')
  await input.fill('https://user:pass@journal.example/path')
  await expect(page.getByRole('button', { name: '存为笔记' })).toBeDisabled()
  await input.fill('https://journal.example/path?token=private')
  await action(page, '存为笔记')
  await page.locator('.nt-editor').getByText('网页 · 补充资料').click()
  await expect(page.getByLabel('原网页地址')).toHaveValue('https://journal.example/path')
})
