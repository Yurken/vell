import { expect, test, type Locator } from '@playwright/test'
import { button, calls, project, reads, send, setup } from './assistantFixture'
import { expectNote, fillNote, notePosition } from './noteEditor'

const quote = '所有划分以首次出现的日期为准。'
const note = '# 数据划分准则\n' + quote + '\n详见附录。'
const memory = '按时间先后划分验证集。'
const unread = '附表保留三位小数。'
const revised = '按样本来源划分验证集。'

for (const theme of ['亮色', '暗色']) {
  test('手动记忆仅关联已读版本，跳到笔记原句，重开后不误指' + (theme === '亮色' ? '新版' : '同序号记忆'), async ({
    page,
  }, info) => {
    const narrow = theme === '暗色'
    const activate = (target: Locator) => (narrow ? target.press('Enter') : target.click())
    await setup(page)
    await page.locator('.start-list').getByText('新建笔记').click()
    await fillNote(page, note)
    await button(page, '新建笔记').click()
    await fillNote(page, '继续处理其他笔记。')
    await button(page, '长期记忆').click()
    await button(page, '新增记忆').click()
    await button(page, '手动勾选').click()
    await page.getByLabel('记忆内容').fill(memory)
    await button(page, '关联出处').click()
    await page.getByRole('dialog', { name: '关联出处' }).getByRole('button', { name: /数据划分准则/ }).click()
    await button(page, '选择原文').click()
    await page.getByRole('textbox', { name: '摘录原文' }).fill(quote)
    await button(page, '使用选段').click()
    await button(page, '保存记忆').click()
    await button(page, '新增记忆').click()
    await button(page, '手动勾选').click()
    await page.getByLabel('记忆内容').fill(unread)
    await button(page, '保存记忆').click()
    await page.keyboard.press('Escape')
    if (narrow) await button(page, '暗色').click()
    await activate(button(page, '本次资料'))
    await activate(button(page, '项目记忆'))
    for (const index of [1, 2]) {
      const box = page.getByRole('checkbox', { name: '项目记忆 · ' + index })
      if (narrow) await box.press('Space')
      else await box.check()
      await expect(box).toBeChecked()
    }
    await activate(button(page, '确认范围'))
    // The host receives two grants but only calls read_material for M1.
    await page.evaluate(() => {
      const read = window.paperReads.run
      window.paperReads.run = (request, emit) => read({ ...request, materialCount: 1 }, emit)
    })
    await send(page, '列出本次拆分要点')
    const turn = page.locator('.exchange').last()
    await expect(turn).toContainText('合成回复 1')
    const [request] = await calls(page)
    expect(request.materialCount).toBe(2)
    expect(request.workspace).toBeUndefined()
    expect(request.history).toEqual([])
    expect(JSON.stringify(request)).not.toMatch(/时间先后|首次出现|附表|数据划分准则/)
    expect(await reads(page)).toMatchObject([{ id: 'M1', kind: 'memory', text: memory }])
    const saved = await project(page)
    const { id, updated } = saved.assistantMemories![0]
    const message = saved.messages.at(-1)!
    expect(message.coverage).toMatchObject({ total: 2, pages: [0], order: [0, 1] })
    expect(message.materialMemoryRefs).toEqual([{ index: 0, id, updated }])
    expect(message.excludeFromHistory).toBe(true)
    expect(message.memoryRefs).toBeUndefined()
    expect(message.source).toBeUndefined()
    expect(JSON.stringify(message)).not.toMatch(/时间先后|首次出现|附表|数据划分准则/)
    if (narrow) {
      await page.setViewportSize({ width: 738, height: 640 })
      await button(page, '打开 Vell').press('Enter')
    }
    const stats = turn.locator('.task-stats')
    const summary = stats.getByText('本轮资料 · 2 · 已读完 1/2')
    await activate(summary)
    await expect(stats.locator('.memory-content')).toHaveText([memory])
    await expect(stats).toContainText('未读取')
    await expect(stats).not.toContainText(unread)
    const links = stats.locator('.memory-link')
    await activate(links.locator('summary'))
    await expect(links.locator('.quote')).toHaveText(quote)
    expect(await stats.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await info.attach('手动记忆原文' + theme, { body: await turn.screenshot(), contentType: 'image/png' })
    await activate(links.getByRole('button', { name: '查看出处 笔记 · 数据划分准则' }))
    await expectNote(page, note)
    const anchor = note.indexOf(quote)
    await expect.poll(() => notePosition(page)).toMatchObject({ anchor, head: anchor + quote.length })
    if (narrow) await button(page, '打开 Vell').press('Enter')
    await activate(button(page, '长期记忆'))
    if (narrow) {
      await activate(button(page, '删除 项目记忆 · 1'))
      await activate(button(page, '确认删除'))
    } else {
      await activate(button(page, '编辑 项目记忆 · 1'))
      await page.getByLabel('记忆内容').fill(revised)
      await activate(button(page, '保存记忆'))
    }
    await page.keyboard.press('Escape')
    if (narrow) await page.setViewportSize({ width: 1440, height: 900 })
    expect((await project(page)).assistantMemories![0].text).toBe(narrow ? unread : revised)
    await page.reload()
    await activate(summary)
    await expect(stats).toContainText('这条记忆已修改或删除')
    await expect(stats).not.toContainText(/时间先后|首次出现|样本来源|附表/)
    await expect(links).toHaveCount(0)
    expect((await project(page)).messages.at(-1)!.materialMemoryRefs).toEqual(message.materialMemoryRefs)
  })
}
