import { test, expect, type Page, type Locator } from '@playwright/test'
import { expectNote, noteInput } from './noteEditor'
import { project } from './assistantFixture'
const btn = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const body = (p: Page) => p.getByLabel('段落正文', { exact: true })
async function launch(p: Page, title: string) {
  await p.keyboard.press('Control+k')
  const search = dialog(p, '搜索项目').getByRole('searchbox')
  await search.fill(title)
  await expect(dialog(p, '搜索项目').locator('.search-entry').first()).toContainText(title)
  await search.press('Enter')
  await expect(dialog(p, title)).toBeVisible()
  return dialog(p, title)
}
async function write(p: Page) {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await body(p).fill('原稿正文内容')
}
test('项目搜索可直接打开内置技能，取消不跳页，选择待核对项后返回同一校验', async ({ page: p }) => {
  await write(p)
  const original = (await project(p)).draftId
  for (const action of ['学术翻译', '生成 PPT', 'GitHub 项目', '专利检索', 'Markdown 整理']) {
    const tool = await launch(p, action)
    if (action === '学术翻译') await expect(tool.getByLabel('原文', { exact: true })).toHaveValue('')
    await p.keyboard.press('Escape')
    await expect(tool).toHaveCount(0)
    await expect(body(p)).toHaveValue('原稿正文内容')
    await expect(p.locator('#left .nav[aria-current=page]')).toHaveText('写作')
  }
  await btn(p, '文稿').click()
  await btn(p, '新建文稿').click()
  await body(p).fill('另一个段落 TODO')
  const alternate = (await project(p)).draftId
  const panel = await launch(p, '文稿校验')
  await panel.getByLabel('选择文稿').selectOption(original)
  await p.keyboard.press('Escape')
  await expect(body(p)).toHaveValue('另一个段落 TODO')
  expect((await project(p)).draftId).toBe(alternate)
  await launch(p, '文稿校验')
  await panel.getByRole('button', { name: /待补内容/ }).click()
  await expect(body(p)).toBeFocused()
  await p.keyboard.insertText('已核对')
  await btn(p, '返回校验').click()
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: /待补内容/ })).toHaveCount(0)
  await p.keyboard.press('Escape')
  await expect(body(p)).toHaveValue('另一个段落 已核对')
})

test('专利摘录可取消、重启与回查，拒绝搜索页和换号，粘贴与入稿全程离线', async ({ page: p, baseURL }) => {
  const sent: string[] = []
  const appOrigin = new URL(baseURL!).origin
  p.on('request', (request) => {
    const url = new URL(request.url())
    if (/^https?:$/.test(url.protocol) && url.origin !== appOrigin) sent.push(request.url())
  })
  await write(p)
  const tool = await launch(p, '专利检索')
  const term = tool.getByLabel('关键词')
  await term.fill('https://patents.google.com/?q=private')
  await expect(tool.getByRole('alert')).toBeVisible()
  await expect(btn(tool, '摘录专利')).toHaveCount(0)
  const url = 'https://patents.google.com/patent/CN1234567A/zh'
  await term.fill(url + '?q=private#abstract')
  await btn(tool, '摘录专利').click()
  const clip = dialog(p, '网页摘录')
  await expect(clip.getByLabel('来源网址')).toHaveValue(url)
  await btn(clip, '返回').click()
  await expect(term).toHaveValue(url + '?q=private#abstract')
  expect((await project(p)).notes).toHaveLength(0)
  await btn(tool, '摘录专利').click()
  await clip.getByLabel('页面标题').fill('合成专利样例')
  await clip.getByLabel('网页正文').fill('样品的测量方法')
  await clip.getByLabel('来源网址').fill(url.replace('123', '999'))
  await expect(btn(clip, '存为笔记')).toBeDisabled()
  await clip.getByLabel('来源网址').fill(url)
  await btn(clip, '存为笔记').click()
  await expectNote(p, '样品的测量方法')
  const record = (await project(p)).notes[0]
  expect(record.web?.url).toBe(url)
  expect(record.web?.accessed).toBeTruthy()
  await p.reload()
  await expect(noteInput(p)).toBeVisible()
  await launch(p, '专利检索')
  await term.fill('CN 1234567 A')
  await tool.getByRole('button', { name: /查看笔记/ }).click()
  await expectNote(p, '样品的测量方法')
  await p.locator('.nt-main').getByRole('button', { name: '用于文稿', exact: true }).first().click()
  const insert = dialog(p, '用于文稿')
  await expect(insert).toContainText('合成专利样例')
  await btn(insert, '插入段落与引用').click()
  const saved = await project(p)
  expect(saved.drafts.find((d) => d.id === saved.draftId)?.blocks.some((b) => b.web?.url === url)).toBe(true)
  expect(sent).toEqual([])
})

test('刊会名称从查询带入本机目录，返回不丢关键词', async ({ page: p }) => {
  await write(p)
  const query = await launch(p, '刊会查询')
  await query.getByLabel('关键词').fill('极地观测')
  await btn(query, '刊会目录').click()
  await expect(dialog(p, '刊会目录').getByRole('searchbox')).toHaveValue('极地观测')
  await p.keyboard.press('Escape')
  await expect(query.getByLabel('关键词')).toHaveValue('极地观测')
  await p.keyboard.press('Escape')
  await expect(body(p)).toHaveValue('原稿正文内容')
})
