import { expect, test } from '@playwright/test'

for (const [theme, name] of [
  ['light', '亮色'],
  ['dark', '暗色'],
]) {
  test(name + '下自动聚焦、点击和键盘返回输入框时只改变原有边线', async ({ page }) => {
    await page.goto('/')
    const sidebar = page.locator('#left')
    await sidebar.getByRole('button', { name, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await sidebar.locator('.proj').click()
    const field = page.getByLabel('项目名称', { exact: true })
    await expect(field).toBeFocused()
    await expect(field).toHaveCSS('outline-style', 'none')
    await expect(field).toHaveCSS('box-shadow', 'none')
    const line = await field.evaluate((el) => getComputedStyle(el).borderColor)
    const bounds = await field.boundingBox()
    await field.fill('焦点检查')
    await field.press('Tab')
    await expect(field).not.toBeFocused()
    await expect(field).not.toHaveCSS('border-color', line)
    await page.keyboard.press('Shift+Tab')
    await expect(field).toBeFocused()
    await expect(field).toHaveCSS('outline-style', 'none')
    expect(await field.boundingBox()).toEqual(bounds)
    await page.keyboard.press('Escape')

    const prompt = page.getByRole('textbox', { name: 'Vell 任务说明', exact: true })
    await prompt.click()
    await expect(prompt).toHaveCSS('outline-style', 'none')
    await expect(page.locator('.composer')).toHaveCSS('border-color', line)
    await sidebar.getByRole('button', { name: '文献库', exact: true }).click()
    const search = page.getByLabel('筛选文献', { exact: true })
    await search.click()
    await expect(search).toHaveCSS('border-color', line)
    await expect(search).toHaveCSS('outline-style', 'none')
  })
}
