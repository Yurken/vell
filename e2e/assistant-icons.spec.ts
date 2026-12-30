import { expect, test, type Locator } from '@playwright/test'
import { expectNote } from './noteEditor'
import { button, question, send, setup } from './assistantFixture'

async function expectIconRow(group: Locator, labels: string[]) {
  const buttons = group.getByRole('button')
  await expect(buttons).toHaveCount(labels.length)
  await expect(group.locator('button > svg')).toHaveCount(labels.length)
  await expect(group.locator('button[title]')).toHaveCount(0)
  await expect(buttons).toHaveText(labels.map(() => ''))
  const boxes = await buttons.evaluateAll((items) =>
    items.map((item) => {
      const { top, height, width } = item.getBoundingClientRect()
      return { top, height, width, border: getComputedStyle(item).borderTopWidth }
    }),
  )
  expect(boxes[0].width).toBeGreaterThan(0)
  for (const [i, label] of labels.entries()) {
    await expect(buttons.nth(i)).toHaveAccessibleName(label)
    expect(boxes[i]).toEqual({ ...boxes[0], border: '0px' })
  }
}

test('窄窗中回复与摘录均为等宽图标，悬停可辨认，键盘可写稿或存笔记', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await setup(page)
  await send(page, '整理本文的研究问题')
  const reply = page.getByRole('group', { name: '回复操作' })
  await expectIconRow(reply, ['用作任务说明', '用于文稿', '存为笔记', '加入研究计划', '存为项目记忆'])
  const write = reply.getByRole('button', { name: '用于文稿' })
  await write.hover()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toHaveText('用于文稿')
  await expect(tooltip).toBeInViewport({ ratio: 1 })
  await write.press('Enter')
  await expect(tooltip).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: '用于文稿' })).toBeVisible()
  await page.keyboard.press('Escape')
  await reply.getByRole('button', { name: '存为笔记' }).press('Space')
  const note = page.getByRole('group', { name: '摘录操作' })
  await expectIconRow(note, ['打开笔记', '用于文稿'])
  await note.getByRole('button', { name: '打开笔记' }).click()
  await expectNote(page, '合成回复 1')
})

test('上下文用量只在输入框显示，键盘可查看，开启新会话时清零', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 900, height: 620 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await setup(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const meter = page.locator('.composer-tools').getByRole('button', { name: '上下文用量' })
  await expect(meter).toHaveAttribute('aria-description', /已用 0%/)
  await send(page, '归纳实验结果')
  await expect(page.locator('.exchange')).toContainText('合成回复 1')
  await expect(page.locator('.exchange .task-stats')).toHaveCount(0)
  await expect(meter.locator('circle')).toHaveCount(2)
  await page.getByRole('combobox', { name: '切换模型' }).focus()
  // macOS WebKit uses Option+Tab to include buttons in keyboard navigation.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect(meter).toBeFocused()
  // Layout changes under a stationary pointer and a streaming answer must leave focus intact.
  await question(page).dispatchEvent('pointerover')
  await page.locator('#right .side-list').dispatchEvent('scroll')
  const hint = page.getByRole('tooltip')
  await expect(hint).toContainText('<1%')
  await expect(hint).toContainText('16,384 Token')
  await expect(hint).toBeInViewport({ ratio: 1 })
  const box = await hint.boundingBox()
  expect(box!.y + box!.height).toBeLessThan((await page.locator('.composer').boundingBox())!.y)
  await page.keyboard.press('Escape')
  await expect(hint).toHaveCount(0)
  await meter.press('Space')
  await expect(hint).toContainText('16,384 Token')
  await button(page, '新会话').click()
  await expect(hint).toHaveCount(0)
  await expect(meter).toHaveAttribute('aria-description', /已用 0%/)
  await expect(meter.locator('circle')).toHaveCount(1)
})

test('失败任务只保留复用说明的图标，点击后恢复任务说明', async ({ page }) => {
  await setup(page, false, 1)
  await send(page, '复核实验记录')
  const reply = page.getByRole('group', { name: '回复操作' })
  await expectIconRow(reply, ['用作任务说明'])
  await reply.getByRole('button', { name: '用作任务说明' }).click()
  await expect(question(page)).toHaveValue('复核实验记录')
})
