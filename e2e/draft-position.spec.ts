import { test, expect, type Locator } from '@playwright/test'
async function checkRange(field: Locator) {
  await expect
    .poll(() =>
      field.evaluate((el: HTMLTextAreaElement) => ({
        selected: el.value.slice(el.selectionStart, el.selectionEnd),
        direction: el.selectionDirection,
      })),
    )
    .toEqual({ selected: '原始结果', direction: 'backward' })
}
test('跨模块后退、前进和重启保留正文反向选区，继续输入只替换选中内容', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  const field = page.getByLabel('段落正文')
  await field.fill('第一段原始结果')
  for (let i = 0; i < 4; i++) await field.press('Shift+ArrowLeft')
  await checkRange(field)
  const notes = page.locator('#left .nav').filter({ hasText: '笔记' }).first()
  await notes.click()
  const back = page.getByRole('button', { name: '后退', exact: true })
  const next = page.getByRole('button', { name: '前进', exact: true })
  await back.click()
  await checkRange(field)
  await next.click()
  await expect(field).toHaveCount(0)
  await back.click()
  await checkRange(field)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(field).toBeFocused()
  await checkRange(field)
  await expect(page.getByRole('button', { name: '处理选区', exact: true })).toBeVisible()
  await page.keyboard.insertText('复核结果')
  await expect(field).toHaveValue('第一段复核结果')
  await field.press('Control+z')
  await expect(field).toHaveValue('第一段原始结果')
})
