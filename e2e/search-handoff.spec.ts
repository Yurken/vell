import { expect, test, type Page } from '@playwright/test'
import { fillNote } from './noteEditor'
import { button, calls, project, question, setup, send, reads } from './assistantFixture'

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const search = (page: Page) => dialog(page, '搜索项目')
const insert = (page: Page) => dialog(page, '用于文稿')
const side = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()

async function find(page: Page, q: string) {
  await page.keyboard.press('Control+k')
  await search(page).getByRole('searchbox').fill(q)
}
const raw = '联合分析的边界条件不同。'
const quote = '按需询问时间范围或筛选标准，'
async function linked(page: Page) {
  await setup(page)
  await page.getByText('开始写作').click()
  const body = page.getByLabel('段落正文')
  await body.fill(raw)
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles('docs/vell-research-plan.pdf')
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  await page.locator('.rd-text span').filter({ hasText: quote }).first().selectText()
  await page.locator('.rd-selection').getByText('用于文稿').click()
  await button(page, '引用到已有段落').click()
  await button(page, '添加引用').click()
  await body.press('Control+Alt+c')
  await page.locator('.citation-results button').filter({ hasText: '阅读位置' }).first().click()
  await button(page, '保存引用').click()
  await expect(page.locator('.paragraph .cite')).toHaveCount(2)
  await page.locator('#right').getByRole('button', { name: 'Vell', exact: true }).click()
}

test('搜索的两处引文在单条与批量预览中可核对，取消保留勾选和展开项，入稿后可整批撤销', async ({ page }) => {
  await linked(page)
  await find(page, '联合分析')
  await button(page, '查看片段').click()
  await button(page, '加入本次资料').click()
  await search(page).getByLabel('分屏原文').selectOption({ index: 1 })
  await search(page).getByRole('button', { name: '用于文稿', exact: true }).click()
  await expect(insert(page)).toContainText(quote)
  await expect(insert(page).locator('.quote')).toHaveCount(2)
  await insert(page).getByRole('button', { name: '取消' }).click()
  await expect(search(page).getByLabel('分屏原文')).toHaveValue('1')
  await expect(search(page)).toContainText('已选 1 段资料')
  await button(page, '批量入稿').click()
  await insert(page).getByText('查看出处 · 2').click()
  await expect(insert(page)).toContainText(quote)
  await page.keyboard.press('Escape')
  await expect(search(page).getByRole('searchbox')).toHaveValue('联合分析')
  await expect(search(page).locator('.search-fragment')).toContainText(raw)
  await button(page, '批量入稿').click()
  await insert(page).getByLabel('第 1 段预览').fill('保留两条来源的综述。')
  await button(page, '插入 1 个段落').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('.paragraph').last().locator('.cite')).toHaveCount(2)
  const blocks = (await project(page)).drafts[0].blocks
  expect(blocks[1].source).toEqual(blocks[0].source)
  expect(blocks[1].extraSources).toEqual(blocks[0].extraSources)
  await button(page, '撤销插入').click()
  await expect(page.getByLabel('段落正文')).toHaveValue(raw)
  await expect(page.locator('.paragraph .cite')).toHaveCount(2)
})

test('核对搜索结果保留原任务，仅工具可读段落，两处来源均可回查', async ({ page }) => {
  await linked(page)
  await send(page, '此前的无关问题')
  await expect(page.getByText('合成回复 1', { exact: true }).first()).toBeVisible()
  await question(page).fill('未发出的问题')
  await find(page, '联合分析')
  await button(page, '查看片段').click()
  await button(page, '加入本次资料').click()
  await expect(search(page).locator('.search-fragment')).toContainText(raw)
  await expect(search(page)).toContainText('已选 1 段资料')
  await button(page, '核对所选资料').click()
  await expect(question(page)).toHaveValue('未发出的问题')
  await expect(page.getByText('合成回复 2', { exact: true })).toBeVisible()
  await expect(page.locator('#right')).toContainText('可选出处 · 2')
  const request = (await calls(page))[1]
  expect(request.history).toEqual([])
  expect(request.prompt).not.toContain('联合分析')
  expect((await reads(page))[0].text).toContain(raw)
  expect(request.prompt).not.toContain(quote)
  expect(request.prompt).not.toMatch(/searchOrigin|extraSources|paperId/)
  const saved = await project(page)
  expect(saved.messages.at(-1)?.source).toBeUndefined()
  expect(saved.messages.at(-1)?.materialSources).toHaveLength(2)
})

async function addRun(page: Page, seed: string) {
  await button(page, '记录实验').click()
  const form = dialog(page, '记录实验')
  await form.getByLabel('实验名称').fill('误差分析')
  await form.getByLabel('结果', { exact: true }).fill('误差为 0%')
  await form.getByLabel('参数', { exact: true }).fill('未公开参数')
  await form.getByLabel('运行日志').fill('未公开日志')
  await form.getByText('复现条件与代码').click()
  await form.getByLabel('随机种子', { exact: true }).fill(seed)
  await button(page, '保存记录').click()
}

test('勾选两条同名实验只读一条时，答复仅可引用实际查阅的实验', async ({ page }) => {
  await setup(page)
  await side(page, '实验')
  for (const seed of ['41', '43']) await addRun(page, seed)
  await find(page, '误差为')
  for (const seed of ['43', '41']) {
    const row = search(page).locator('.search-entry').filter({ hasText: '种子 ' + seed })
    await row.getByRole('button', { name: '查看片段' }).click()
    await row.getByRole('button', { name: '加入本次资料' }).click()
  }
  await button(page, '添加到任务').click()
  await page.evaluate(() => {
    const read = window.paperReads.run
    window.paperReads.run = (request, emit) => read({ ...request, materialCount: 1 }, emit)
  })
  await send(page, '查阅第一条实验')
  await expect(page.getByText('合成回复 1', { exact: true })).toBeVisible()
  const saved = await project(page)
  const msg = saved.messages.at(-1)!
  expect(msg.coverage).toMatchObject({ total: 2, pages: [0] })
  expect(msg.runChoices?.map((choice) => choice.id)).toEqual([saved.runs.find((r) => r.seed === '43')!.id])
  expect(JSON.stringify(await reads(page))).not.toMatch(/未公开参数|未公开日志/)
})

test('同名同值实验搜索以本机序号区分，只带出指定结果，回答回到正确实验', async ({ page }) => {
  await setup(page)
  await side(page, '实验')
  for (const seed of ['41', '43']) await addRun(page, seed)
  await find(page, '误差为')
  const second = search(page).locator('.search-entry').filter({ hasText: '种子 43' })
  await second.getByRole('button', { name: '查看片段' }).click()
  await second.getByRole('button', { name: '加入本次资料' }).click()
  await button(page, '批量入稿').click()
  await expect(insert(page)).toContainText('第 2 次 · 种子 43')
  await page.keyboard.press('Escape')
  await button(page, '核对所选资料').click()
  await expect(button(page, '预览插入')).toBeVisible()
  const payload = (await calls(page))[0].prompt
  expect(payload).not.toContain('误差为')
  expect((await reads(page))[0].text).toContain('误差为 0%')
  expect(payload).not.toMatch(/第 2 次|种子|未公开|runId|searchOrigin/)
  const saved = await project(page)
  expect(saved.messages.at(-1)?.runChoices?.map((m) => m.id)).toEqual([
    saved.runs.find((r) => r.seed === '43')?.id,
  ])
})

test('检索后原笔记变动须重选，不把新正文静默替换进待发内容', async ({ page }) => {
  await setup(page, true)
  await side(page, '笔记')
  await button(page, '新建笔记').click()
  await fillNote(page, '初步推断')
  await find(page, '初步推断')
  await button(page, '查看片段').click()
  await button(page, '加入本次资料').click()
  await button(page, '添加到任务').click()
  await fillNote(page, '修订后的私有正文')
  await question(page).fill('核对这条检索片段')
  await button(page, '执行任务').click()
  await expect(page.locator('.toast')).toContainText('检索片段或出处已变化')
  await button(page, '本次资料').click()
  const box = dialog(page, '本次资料')
  await expect(box).toContainText('检索片段或出处已变化')
  await expect(box).not.toContainText('修订后的私有正文')
  await expect(button(page, '确认范围')).toBeDisabled()
  expect(await calls(page)).toHaveLength(0)
})

test('保留已写问题，分两次追加检索片段，重复选择不重复附加，重新勾选后才更新', async ({ page }) => {
  await setup(page, true)
  await side(page, '笔记')
  for (const text of ['观测地点来自北区', '测量频率每秒一次']) {
    await button(page, '新建笔记').click()
    await fillNote(page, text)
  }
  const original = '请对照我的两项记录。'
  await question(page).fill(original)
  for (const word of ['观测地点', '测量频率']) {
    await find(page, word)
    await button(page, '查看片段').click()
    await button(page, '加入本次资料').click()
    await button(page, '添加到任务').click()
    await expect(question(page)).toHaveValue(original)
  }
  await expect(page.locator('.assistant-files .selected-quote')).toHaveCount(2)
  await page.keyboard.press('Control+k')
  await button(page, '添加到任务').click()
  await expect(page.locator('.assistant-files .selected-quote')).toHaveCount(2)
  await fillNote(page, '测量频率每秒两次')
  await page.keyboard.press('Control+k')
  await expect(search(page)).toContainText('已变更或移除')
  await button(page, '查看片段').click()
  await button(page, '加入本次资料').click()
  await button(page, '添加到任务').click()
  await expect(question(page)).toHaveValue(original)
  await expect(page.locator('.assistant-files .selected-quote')).toHaveCount(2)
  expect(await calls(page)).toHaveLength(0)
  await button(page, '本次资料').click()
  const preview = dialog(page, '本次资料')
  await expect(preview).not.toContainText('每秒一次')
  await expect(preview).toContainText('观测地点来自北区')
  await expect(preview).toContainText('每秒两次')
  await button(page, '取消').click()
  await button(page, '执行任务').click()
  await expect.poll(async () => (await calls(page)).length).toBe(1)
  const payload = (await calls(page))[0]
  expect(payload.history).toEqual([])
  expect(payload.prompt).toContain(original)
  expect(payload.prompt).not.toContain('每秒一次')
})
