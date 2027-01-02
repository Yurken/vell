import { resolve } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { button, calls, project, send, setup } from './assistantFixture'
import { expectNote, fillNote } from './noteEditor'

const quote = '按需询问时间范围或筛选标准，'
const excerpt = '时间范围或筛选标准'
const note = '# 检索依据\n已核对论文中的建议。'
const scratch = '下一轮还要补充检索词。'
const memory = '开始检索前先明确纳入条件。'

test('相同原句在正文和网页摘录之间切换，查看来源不访问外网，取消重新选择不更改出处', async ({ page }) => {
  const url = 'https://journal.example/datasets'
  const opened: string[] = []
  await page.route('https://journal.example/**', async (r) => {
    opened.push(r.request().url())
    await r.abort()
  })
  await setup(page)
  await page.keyboard.press('Alt+Shift+v')
  await button(page, '网页摘录').click()
  await page.getByLabel('来源网址').fill(url + '?token=private')
  await page.getByLabel('页面标题').fill('附录与数据')
  await page.getByLabel('网页正文').fill(quote)
  await button(page, '存为笔记').click()
  await expectNote(page, quote)
  await button(page, '长期记忆').click()
  await button(page, '新增记忆').click()
  await page.getByLabel('记忆内容').fill(memory)
  await button(page, '关联出处').click()
  await page.getByRole('dialog', { name: '关联出处' }).getByRole('button', { name: new RegExp(quote) }).click()
  await button(page, '选择原文').click()
  const picker = page.getByRole('dialog', { name: '选择原文' })
  const field = picker.getByRole('button', { name: '网页摘录' })
  await expect(field).toHaveAttribute('aria-pressed', 'true')
  await button(page, '笔记正文').press('Enter')
  await picker.getByLabel('摘录原文').fill(excerpt)
  await field.press('Enter')
  await expect(picker.getByLabel('摘录原文')).toHaveValue('')
  await picker.getByLabel('摘录原文').fill(excerpt)
  await button(page, '使用选段').click()
  await button(page, '保存记忆').click()
  await button(page, '编辑 项目记忆 · 1').click()
  await button(page, '重新选择原文').click()
  await expect(field).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByLabel('摘录原文')).toHaveValue(excerpt)
  await button(page, '笔记正文').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const manager = page.getByRole('dialog', { name: '长期记忆', exact: true })
  await manager.locator('.memory-link .cite').press('Enter')
  const source = page.getByRole('dialog', { name: '网页来源' })
  await expect(source.getByLabel('原网页地址')).toHaveValue(url)
  await expect(source.locator('blockquote')).toHaveText(quote)
  await page.keyboard.press('Escape')
  await expect(manager).toBeVisible()
  await page.keyboard.press('Escape')
  expect((await project(page)).assistantMemories?.[0].origin?.range?.field).toBe('web')
  await send(page, '整理下一轮检索计划')
  const turn = page.locator('.exchange').last()
  await expect(turn).toContainText('合成回复 1')
  await turn.getByText('本轮长期记忆 · 1').click()
  await turn.locator('.memory-link .cite').click()
  await expect(source).toContainText('附录与数据')
  expect(JSON.stringify(await calls(page))).not.toMatch(/时间范围|筛选标准|附录与数据|journal.example/)
  expect(opened).toEqual([])
})

for (const theme of ['亮色', '暗色']) {
  test('从长期记忆和本轮回答回到 PDF 摘录，返回后保留工作笔记 · ' + theme, async ({ page }, info) => {
    const narrow = theme === '暗色'
    const activate = (target: Locator) => (narrow ? target.press('Enter') : target.click())
    await setup(page)
    await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(resolve('docs/vell-research-plan.pdf'))
    const reader = page.getByLabel('PDF 阅读器')
    const number = reader.getByLabel('页码', { exact: true })
    await expect(number).toHaveValue('1')
    await number.fill('7')
    await number.press('Enter')
    const sheet = reader.locator('.rd-sheet[data-page="7"]')
    await sheet.locator('.rd-text span').filter({ hasText: quote }).selectText()
    await page.locator('.rd-selection').getByRole('button', { name: '摘录', exact: true }).click()
    await page.locator('#left').getByRole('button', { name: /^笔记/ }).click()
    await expectNote(page, quote)
    // Exercise both an unedited excerpt note and one with a separate summary.
    if (!narrow) await fillNote(page, note)
    const body = narrow ? quote : note
    const title = narrow ? quote : '检索依据'
    await button(page, '新建笔记').click()
    await fillNote(page, scratch)
    await page.locator('#right').getByRole('button', { name: 'Vell', exact: true }).click()
    await button(page, '长期记忆').click()
    await button(page, '新增记忆').click()
    await page.getByLabel('记忆内容').fill(memory)
    await button(page, '关联出处').click()
    await page.getByRole('dialog', { name: '关联出处' }).getByRole('button', { name: new RegExp(title) }).click()
    await button(page, '选择原文').click()
    const paper = button(page, 'PDF 摘录')
    await expect(paper).toHaveAttribute('aria-pressed', String(narrow))
    if (!narrow) await paper.click()
    await expect(page.getByRole('textbox', { name: '笔记原文' })).toHaveValue(quote)
    await page.getByRole('textbox', { name: '摘录原文' }).fill(excerpt)
    await button(page, '使用选段').press('Enter')
    await button(page, '保存记忆').click()
    const manager = page.getByRole('dialog', { name: '长期记忆', exact: true })
    await expect(manager.locator('.memory-content')).toHaveText(memory)
    await page.keyboard.press('Escape')
    const saved = await project(page)
    const source = saved.notes.find((n) => n.text === body)!.source!
    const start = quote.indexOf(excerpt)
    expect(source).toMatchObject({ quote, page: 7 })
    expect(saved.assistantMemories![0].origin?.range).toEqual({ field: 'pdf', start, end: start + excerpt.length })
    if (narrow) {
      await button(page, '暗色').click()
      await page.setViewportSize({ width: 738, height: 640 })
      await button(page, '打开 Vell').press('Enter')
    }
    await activate(button(page, '长期记忆'))
    const turn = page.locator('.exchange').last()
    for (const panel of [manager, turn]) {
      if (panel === turn) {
        await send(page, '整理下一轮检索计划')
        await expect(turn).toContainText('合成回复 1')
        const [request] = await calls(page)
        expect(request.prompt).toContain(memory)
        expect(JSON.stringify(request)).not.toMatch(/时间范围|筛选标准|检索依据|vell-research-plan/)
        await activate(turn.getByText('本轮长期记忆 · 1'))
      }
      const links = panel.locator('.memory-link')
      const pdf = links.getByRole('button', { name: /vell-research-plan.*第 7 页/ })
      await expect(links.getByRole('button', { name: '查看出处 笔记 · ' + title })).toBeVisible()
      await expect(pdf).toBeVisible()
      await activate(links.locator('summary'))
      await expect(links.locator('.quote')).toHaveText(excerpt)
      expect(await links.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      await info.attach((panel === manager ? '记忆管理' : '本轮记忆') + theme, {
        body: await panel.screenshot(),
        contentType: 'image/png',
      })
      await activate(pdf)
      await expect(manager).toHaveCount(0)
      await expect(number).toHaveValue('7')
      await expect(sheet.locator('.rd-marks span').first()).toBeInViewport()
      // The reader must receive the frozen page coordinates, not excerpt-relative offsets.
      if (!narrow) expect((await project(page)).focus).toEqual(source)
      await activate(reader.getByRole('button', { name: '返回笔记' }))
      await expectNote(page, scratch)
      if (narrow) await button(page, '打开 Vell').press('Enter')
    }
    const summary = turn.getByText('本轮长期记忆 · 1')
    if (!(await turn.locator('.memory-link').isVisible())) await activate(summary)
    await activate(turn.getByRole('button', { name: '查看出处 笔记 · ' + title }))
    await expectNote(page, body)
    await fillNote(page, note + '\n需复核上下文。')
    if (narrow) await button(page, '打开 Vell').press('Enter')
    if (!(await turn.locator('.memory-link').isVisible())) await activate(summary)
    await expect(turn).toContainText('出处已变化')
    await expect(turn.locator('.memory-link .cite')).toHaveCount(0)
  })
}
