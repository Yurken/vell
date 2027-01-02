import { expect, test, type Locator, type Page } from '@playwright/test'
import { expectNote, fillNote } from './noteEditor'
import { project } from './assistantFixture'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const go = (page: Page, name: string) => button(page.locator('#left'), name).click()
const frame = (page: Page) => dialog(page, '框选标注')
const edit = (page: Page, text: string) => button(page, '编辑标注 · ' + text).click()
const original = '样本直径为 31 μm'
const corrected = '样本直径为 37 μm'

async function draw(page: Page) {
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  if (!(await button(page, '框选').isVisible())) await button(page, '标注工具').click()
  await button(page, '框选').click()
  const sheet = await page.locator('.rd-sheet[aria-current=page] .rd-draw').boundingBox()
  if (!sheet) throw Error('页面未加载')
  await page.mouse.move(sheet.x + sheet.width * 0.15, sheet.y + sheet.height * 0.17)
  await page.mouse.down()
  await page.mouse.move(sheet.x + sheet.width * 0.36, sheet.y + sheet.height * 0.26, { steps: 8 })
  await page.mouse.up()
  await frame(page).getByLabel('备注', { exact: true }).fill(original)
}

async function adopt(page: Page) {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await draw(page)
  await button(frame(page), '存为笔记').click()
  await edit(page, original)
  await button(frame(page), '用于文稿').click()
  const insert = dialog(page, '用于文稿')
  await expect(insert.getByLabel('段落预览')).toHaveValue(original)
  await insert.getByLabel('附上框选图片').uncheck()
  await button(insert, '插入段落与引用').click()
  await expect(page.getByLabel('段落正文')).toHaveValue(original)
  const saved = await project(page)
  const mark = saved.papers[0].annotations![0]
  expect(mark.source.rect).toBeDefined()
  expect(mark.source.quote).toBe('')
  for (const item of [saved.notes[0], saved.drafts[0].blocks[0]]) {
    expect(item.source).toEqual(mark.source)
    expect(item.annotation).toMatchObject({
      id: mark.id,
      paperId: mark.source.paperId,
      field: 'excerpt',
      text: original,
    })
  }
  return mark
}

async function correct(page: Page) {
  await edit(page, original)
  await frame(page).getByLabel('备注', { exact: true }).fill(corrected)
  await button(frame(page), '保存标注').click()
  await expect(button(page, '编辑标注 · ' + corrected)).toBeVisible()
}

test('标注引用逐处核对，取消保留手改，更新段落可撤销且不改笔记或送审稿', async ({ page }) => {
  const mark = await adopt(page)
  const body = page.getByLabel('段落正文')
  const manual = '初测直径约 31 μm，待复核。'
  const revised = '复核图中刻度后，样本直径为 37 μm。'
  await body.fill(manual)
  await go(page, '投稿')
  await button(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('研究季刊')
  await button(page, '保存投稿').click()
  await button(page, '保存送审稿').click()
  await expect(dialog(page, '送审稿')).toContainText(manual)
  await button(dialog(page, '送审稿'), '关闭').click()
  const snapshot = (await project(page)).submissions[0].snapshot
  expect(snapshot?.blocks[0].text).toBe(manual)
  await go(page, '写作')
  await page.locator('.paragraph .cite').click()
  await correct(page)
  await edit(page, corrected)
  await button(frame(page), '查看引用').click()
  const list = dialog(page, '标注引用')
  const draft = list.locator('li').filter({ hasText: '文稿' })
  const note = list.locator('li').filter({ hasText: '笔记' })
  await expect(list.locator('li')).toHaveCount(2)
  await expect(button(note, '核对')).toBeEnabled()
  await button(draft, '核对').click()
  const review = dialog(page, '核对标注')
  const revision = review.getByLabel('修订内容')
  await expect(revision).toHaveValue(manual)
  await button(review, '仅替换 31 → 37').click()
  await expect(revision).toHaveValue('初测直径约 37 μm，待复核。')
  await button(review, '还原').click()
  await expect(revision).toHaveValue(manual)
  await revision.fill('取消后应舍弃的草稿。')
  await button(review, '取消').click()
  await button(dialog(page, '放弃未保存的更改？'), '放弃更改').click()
  await expect(review).toHaveCount(0)
  await expect(list).toBeVisible()
  expect((await project(page)).drafts[0].blocks[0].text).toBe(manual)
  await button(draft, '核对').click()
  await expect(revision).toHaveValue(manual)
  await button(review, '采用标注文字').click()
  await expect(revision).toHaveValue(corrected)
  await revision.fill(revised)
  await button(review, '更新段落').click()
  await expect(draft).toContainText('已核对')
  await expect(button(note, '核对')).toBeEnabled()
  await button(draft, '打开').click()
  await expect(body).toHaveValue(revised)
  await page.getByRole('button', { name: /^撤销(修改|编辑)$/ }).click()
  await expect(body).toHaveValue(manual)
  await expect(button(page.locator('.paragraph'), '标注已更新')).toBeVisible()
  await button(page, '重做编辑').click()
  await expect(body).toHaveValue(revised)
  await expect(button(page.locator('.paragraph'), '标注已更新')).toHaveCount(0)
  const saved = await project(page)
  expect(saved.drafts[0].blocks[0]).toMatchObject({
    text: revised,
    source: mark.source,
    annotation: { id: mark.id, text: corrected },
  })
  expect(saved.notes[0]).toMatchObject({ text: original, annotation: { id: mark.id, text: original } })
  expect(saved.submissions[0].snapshot).toEqual(snapshot)
  await page.reload()
  await expect(body).toHaveValue(revised)
  await go(page, '投稿')
  await button(page, '查看送审稿').click()
  await expect(dialog(page, '送审稿')).toContainText(manual)
  await expect(dialog(page, '送审稿')).not.toContainText(revised)
})

test('从笔记和写作分别核对同一标注，保留笔记历史与原始框选位置', async ({ page }) => {
  const mark = await adopt(page)
  const manual = '样本直径待核对，注意单位。'
  await go(page, '笔记')
  await fillNote(page, manual)
  await page.locator('.nt-source .cite').click()
  await correct(page)
  await go(page, '笔记')
  const review = dialog(page, '核对标注')
  const revision = review.getByLabel('修订内容')
  const notice = button(page.locator('.nt-editor'), '标注已更新')
  await notice.click()
  await expect(revision).toHaveValue(manual)
  await button(review, '采用标注文字').click()
  await expect(revision).toHaveValue(corrected)
  await button(review, '更新笔记').click()
  await expect(review).toHaveCount(0)
  await expectNote(page, corrected)
  await expect(notice).toHaveCount(0)
  const saved = await project(page)
  expect(saved.notes[0].versions?.[0]).toMatchObject({
    text: manual,
    annotation: { id: mark.id, text: original },
  })
  expect(saved.drafts[0].blocks[0].text).toBe(original)
  await page.reload()
  await expectNote(page, corrected)
  await expect(notice).toHaveCount(0)
  await button(page, '笔记版本').click()
  await expect(dialog(page, '笔记版本').getByLabel('版本预览')).toHaveText(manual)
  await button(dialog(page, '笔记版本'), '恢复此版本').click()
  await expectNote(page, manual)
  await notice.click()
  await expect(revision).toHaveValue(manual)
  await button(review, '保留现文并确认').click()
  await expect(review).toHaveCount(0)
  await expectNote(page, manual)
  await expect(notice).toHaveCount(0)
  await go(page, '写作')
  await button(page.locator('.paragraph'), '标注已更新').click()
  await button(review, '采用标注文字').click()
  await expect(revision).toHaveValue(corrected)
  await button(review, '更新段落').click()
  await expect(review).toHaveCount(0)
  await expect(page.getByLabel('段落正文')).toHaveValue(corrected)
  const updated = await project(page)
  expect(updated.notes[0].text).toBe(manual)
  for (const item of [updated.notes[0], updated.drafts[0].blocks[0]]) {
    expect(item.annotation).toMatchObject({ id: mark.id, text: corrected })
    expect(item.source).toEqual(mark.source)
  }
  await page.locator('.paragraph .cite').click()
  await expect(page.locator('.rd-marks span').first()).toBeInViewport()
})

test('删除标注后在原处重画同文框选，旧笔记和段落不改绑', async ({ page }) => {
  const mark = await adopt(page)
  await page.locator('.paragraph .cite').click()
  await edit(page, original)
  await button(frame(page), '删除标注').click()
  await expect(page.locator('.rd-annotation .rd-area')).toHaveCount(0)
  await expect(page.locator('.rd-pane')).toHaveJSProperty('scrollTop', 0)
  await draw(page)
  await button(frame(page), '保存标注').click()
  await edit(page, original)
  await frame(page).getByLabel('备注', { exact: true }).fill(corrected)
  await button(frame(page), '保存并查看引用').click()
  const list = dialog(page, '标注引用')
  await expect(list).toContainText('暂无关联笔记或文稿')
  await expect(button(list, '核对')).toHaveCount(0)
  await button(list, '关闭').click()
  const replacement = (await project(page)).papers[0].annotations![0]
  expect(replacement.id).not.toBe(mark.id)
  expect(replacement.note).toBe(corrected)
  for (const key of ['x', 'y', 'w', 'h'] as const)
    expect(replacement.source.rect![key]).toBeCloseTo(mark.source.rect![key], 2)
  await page.reload()
  for (const [tab, scope] of [
    ['笔记', '.nt-editor'],
    ['写作', '.paragraph'],
  ]) {
    await go(page, tab)
    const row = page.locator(scope)
    await expect(row).toContainText('标注已移除')
    await expect(button(row, '标注已更新')).toHaveCount(0)
  }
  const saved = await project(page)
  for (const item of [saved.notes[0], saved.drafts[0].blocks[0]]) {
    expect(item).toMatchObject({
      text: original,
      source: mark.source,
      annotation: { id: mark.id, text: original },
    })
  }
})
