import { test, expect } from '@playwright/test'
import { expectNote, fillNote } from './noteEditor'
test('从不同查询收集段落，排序并一次写入，引用笔记可往返，整批撤销', async ({ page }) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/')
  await page.locator('#left .nav').filter({ hasText: '笔记' }).first().click()
  for (const text of ['第一种论证', '第二种论证']) {
    await click('新建笔记')
    await fillNote(page, text)
  }
  await page.keyboard.press('Control+k')
  const search = page.getByRole('dialog', { name: '搜索项目' })
  for (const q of ['第一种', '第二种']) {
    await search.getByRole('searchbox').fill(q)
    await click('查看片段')
    await click('加入本次资料')
  }
  await click('批量入稿')
  await click('上移第 2 段')
  await expect(page.getByLabel('第 1 段预览')).toHaveValue('第二种论证')
  await page.getByLabel('第 1 段预览').fill('重述第二种论证')
  await click('插入 2 个段落')
  const blocks = page.getByLabel('段落正文')
  await expect(blocks).toHaveCount(2)
  await expect(blocks.first()).toHaveValue('重述第二种论证')
  await page.locator('.paragraph .block-note').first().click()
  await expectNote(page, '第二种论证')
  await click('后退')
  await click('撤销插入')
  await expect(blocks).toHaveCount(1)
  await expect(blocks).toHaveValue('')
})
