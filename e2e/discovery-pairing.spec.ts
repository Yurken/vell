import { expect, test, type Locator, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { project } from './assistantFixture'
import { drop } from './dropFile'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const discover = (p: Page) => dialog(p, '发现文献')
const pair = (p: Page) => dialog(p, '补充全文')
const matches = (p: Page) => dialog(p, '选择匹配的项目文献')
const row = (root: Locator, title: string) =>
  root.locator('.lib-choice').filter({
    has: root.page().getByRole('checkbox', { name: title, exact: true }),
  })
const nav = (p: Page, label: string) => button(p.locator('#left'), label).click()
const pdf = resolve('docs/vell-research-plan.pdf')
const query = '干预效果与复核'
const requests = (p: Page) => p.evaluate(() => JSON.parse(sessionStorage.getItem('pair-searches') ?? '[]'))

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await nav(page, '文献库')
})

function ris(title: string, doi = '', year = '', author = '') {
  return [
    'TY  - JOUR',
    'TI  - ' + title,
    doi && 'DO  - ' + doi,
    year && 'PY  - ' + year,
    author && 'AU  - ' + author,
    'ER  -',
  ]
    .filter(Boolean)
    .join('\n')
}

async function file(page: Page, records: string[]) {
  await button(page, '发现文献').click()
  const d = discover(page)
  await button(d, 'RIS / BibTeX / Zotero').click()
  await d.getByLabel('导入书目').setInputFiles({
    name: '资料.ris',
    mimeType: 'text/plain',
    buffer: Buffer.from(records.join('\n')),
  })
  await expect(d.locator('.lib-choice')).toHaveCount(Math.min(records.length, 25))
}

async function seed(page: Page, records: string[]) {
  await file(page, records)
  await button(discover(page), '加入项目 · ' + records.length).click()
  await expect(page.locator('.lib-entry')).toHaveCount(records.length)
}

async function online(page: Page) {
  await button(page, '发现文献').click()
  const d = discover(page)
  await button(d, 'Crossref').click()
  await d.getByLabel('检索词', { exact: true }).fill(query)
  await button(d, '联网检索设置').click()
  await page.getByLabel('允许手动联网检索文献').check()
  await button(page, '保存设置').click()
  // Install after browser storage initialization. Only the Crossref transport is simulated.
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(name: string, args: { query: string }) {
          if (name === 'plugin:event|listen' || name === 'plugin:event|unlisten') return 1
          if (name !== 'search_papers') throw Error(name)
          const calls = JSON.parse(sessionStorage.getItem('pair-searches') ?? '[]')
          calls.push(args.query)
          sessionStorage.setItem('pair-searches', JSON.stringify(calls))
          const items = Array.from({ length: 20 }, (_, i) => ({
            title: ['第' + calls.length + '批研究' + i],
            DOI: '10.7777/' + calls.length + '-' + i,
          }))
          return JSON.stringify({ message: { items } })
        },
      },
    })
  })
  return d
}

async function attach(page: Page) {
  await pair(page).getByLabel('本地 PDF').setInputFiles(pdf)
  await button(pair(page), '关联并打开').click()
  await expect(discover(page)).toHaveCount(0)
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
}

test('普通检索补充全文，失败和取消不入库，返回时保留检索词和其他勾选且不再联网', async ({ page }) => {
  await seed(page, [ris('本地题名', '10.7777/1-3')])
  const prior = (await project(page)).candidates
  const d = await online(page)
  await button(d, '在 Crossref 检索').click()
  const known = row(d, '第1批研究3')
  await expect(known).toContainText('已在书目')
  await expect(button(known, '补充全文')).toBeEnabled()
  const chosen = row(d, '第1批研究1')
  const other = row(d, '第1批研究2')
  await chosen.getByRole('checkbox').check()
  await other.getByRole('checkbox').check()
  await button(chosen, '补充全文').click()
  await pair(page)
    .getByLabel('本地 PDF')
    .setInputFiles({
      name: '无效.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('not a PDF'),
    })
  await button(pair(page), '关联并打开').click()
  await expect(pair(page).getByRole('alert')).toContainText('有效的 PDF')
  await button(pair(page), '取消').click()
  await expect(d.getByLabel('检索词', { exact: true })).toHaveValue(query)
  await expect(chosen.getByRole('checkbox')).toBeChecked()
  await expect(other.getByRole('checkbox')).toBeChecked()
  const before = await project(page)
  expect(before.papers).toHaveLength(0)
  expect(before.candidates).toEqual(prior)
  await button(chosen, '补充全文').click()
  await attach(page)
  const saved = await project(page)
  expect(saved.papers).toHaveLength(1)
  expect(saved.papers[0]).toMatchObject({ title: '第1批研究1', doi: '10.7777/1-1' })
  expect(saved.candidates).toEqual(prior)
  await button(page, '返回发现文献').click()
  await expect(d.getByLabel('检索词', { exact: true })).toHaveValue(query)
  await expect(button(chosen, '打开全文')).toBeVisible()
  await expect(other.getByRole('checkbox')).toBeChecked()
  await expect(button(d, '加入项目 · 1')).toBeEnabled()
  expect(await requests(page)).toEqual([query])
})

test('关注的第二页只移除成功关联项，取消不改变未读和勾选，重启仍能继续筛选', async ({ page }) => {
  const d = await online(page)
  await button(d, '关注检索').click()
  await button(d, '刷新 Crossref').click()
  await expect(d.locator('.lib-choice')).toHaveCount(20)
  await button(d, '刷新 Crossref').click()
  await d.getByLabel('结果范围').selectOption('unread')
  await button(d, '下一页').click()
  const chosen = row(d, '第1批研究17')
  const other = row(d, '第1批研究18')
  await chosen.getByRole('checkbox').check()
  await other.getByRole('checkbox').check()
  const prior = (await project(page)).discoveryFeeds![0]
  expect(prior.picked).toHaveLength(2)
  await button(chosen, '补充全文').click()
  await button(pair(page), '取消').click()
  await expect(d).toContainText('2 / 2')
  expect((await project(page)).discoveryFeeds![0]).toEqual(prior)
  await button(chosen, '补充全文').click()
  await attach(page)
  const feed = (await project(page)).discoveryFeeds![0]
  expect(feed.picked).toEqual(['doi:10.7777/1-18'])
  expect(feed.unread).toEqual(prior.unread.filter((id) => id !== 'doi:10.7777/1-17'))
  await button(page, '返回发现文献').click()
  await expect(d.getByLabel('结果范围')).toHaveValue('unread')
  await expect(d).toContainText('2 / 2')
  await expect(chosen).toHaveCount(0)
  await expect(other.getByRole('checkbox')).toBeChecked()
  expect(await requests(page)).toEqual([query, query])
  await page.reload()
  await nav(page, '文献库')
  await button(page, '发现文献').click()
  await expect(d.getByLabel('检索词', { exact: true })).toHaveValue(query)
  await expect(d.getByLabel('结果范围')).toHaveValue('unread')
  await expect(d).toContainText('2 / 2')
  await expect(chosen).toHaveCount(0)
  await expect(other.getByRole('checkbox')).toBeChecked()
  expect(await requests(page)).toEqual([query, query])
})

test('RIS 文件第二页按 DOI 补配已有候选，保留手改题名和作者，返回仍按原选择', async ({ page }) => {
  const doi = '10.7777/entry'
  await seed(page, [ris('原始书目', doi)])
  await button(page, '编辑文献信息').click()
  const editor = dialog(page, '编辑文献信息')
  await editor.getByLabel('标题').fill('人工校订的标题')
  await editor.getByLabel('作者').fill('Wu')
  await button(editor, '保存').click()
  await file(page, [
    ...Array.from({ length: 25 }, (_, i) => ris('文献' + i, '10.7777/item' + i)),
    ris('检索题名', 'https://doi.org/10.7777/ENTRY', '2024', 'Lee'),
    ris('另一个结果', '10.7777/other'),
  ])
  const d = discover(page)
  await button(d, '下一页').click()
  const other = row(d, '另一个结果')
  await other.getByRole('checkbox').uncheck()
  await button(other, '补充全文').click()
  await button(pair(page), '取消').click()
  await expect(d).toContainText('2 / 2')
  await expect(other.getByRole('checkbox')).not.toBeChecked()
  const existing = row(d, '检索题名')
  await expect(existing).toContainText('已在书目')
  await button(existing, '补充全文').click()
  await expect(pair(page)).toContainText('人工校订的标题')
  await attach(page)
  const saved = await project(page)
  expect(saved.papers).toHaveLength(1)
  expect(saved.papers[0]).toMatchObject({ title: '人工校订的标题', authors: 'Wu', doi })
  expect(saved.candidates ?? []).toHaveLength(0)
  await button(page, '返回发现文献').click()
  await expect(d).toContainText('2 / 2')
  await expect(other.getByRole('checkbox')).not.toBeChecked()
  await expect(button(existing, '打开全文')).toBeVisible()
  await expect(button(d, '加入项目 · 25')).toBeEnabled()
})

test('写作中拖入 RIS 补全文不离开原稿，DOI 冲突不产生候选、不改已关联文献', async ({ page }) => {
  await seed(page, [ris('项目内主试验', '10.7777/main')])
  await nav(page, '写作')
  const body = page.getByLabel('段落正文')
  await body.fill('保留手改的原稿。')
  await drop(page, '对照.ris', [ris('主试验', '10.7777/main'), ris('独立试验', '10.7777/other')].join('\n'))
  const d = dialog(page, '导入书目')
  await button(row(d, '主试验'), '补充全文').click()
  await expect(pair(page)).toContainText('项目内主试验')
  await pair(page).getByLabel('本地 PDF').setInputFiles(pdf)
  await button(pair(page), '确认关联').click()
  await expect(row(d, '主试验')).toContainText('已有全文')
  const before = await project(page)
  expect(before.view).toBe('write')
  expect(before.papers).toHaveLength(1)
  expect(before.papers[0].title).toBe('项目内主试验')
  expect(before.candidates ?? []).toHaveLength(0)
  const other = row(d, '独立试验')
  await button(other, '补充全文').click()
  await pair(page).getByLabel('项目内 PDF').selectOption(before.papers[0].id)
  await button(pair(page), '确认关联').click()
  await expect(pair(page).getByRole('alert')).toContainText('DOI 不一致')
  await button(pair(page), '取消').click()
  await expect(other.getByRole('checkbox')).toBeChecked()
  await button(d, '取消').click()
  await expect(body).toHaveValue('保留手改的原稿。')
  const after = await project(page)
  expect(after.papers).toEqual(before.papers)
  expect(after.candidates ?? []).toHaveLength(0)
  expect(after.drafts[0].blocks).toEqual(before.drafts[0].blocks)
  expect(after.drafts[0].versions).toEqual(before.drafts[0].versions)
})

test('缺年同题可独立保留，多条同名候选按具体 DOI 选择，仅合并选中一条', async ({ page }) => {
  await seed(page, [
    ris('缺年待核', '10.7777/known', '2024', 'Zhao'),
    ris('同题试验', '10.7777/one', '2022', 'Lin'),
    ris('同题试验', '10.7777/two', '2023', 'Tan'),
  ])
  const before = (await project(page)).candidates!
  await file(page, [ris('缺年待核', '', '', 'Sun'), ris('同题试验')])
  const d = discover(page)
  for (const title of ['缺年待核', '同题试验']) {
    await expect(row(d, title)).toContainText('需核对')
    await expect(row(d, title).getByRole('checkbox')).toBeDisabled()
  }
  await button(row(d, '缺年待核'), '核对书目').click()
  await button(matches(page), '关闭').click()
  expect((await project(page)).candidates).toEqual(before)
  await button(row(d, '缺年待核'), '核对书目').click()
  await button(matches(page), '独立保留').click()
  await expect(matches(page)).toHaveCount(0)
  const kept = (await project(page)).candidates!
  expect(kept).toHaveLength(4)
  expect(kept).toEqual(
    expect.arrayContaining([
      ...before,
      expect.objectContaining({ title: '缺年待核', authors: 'Sun', doi: '' }),
    ]),
  )
  await button(row(d, '同题试验'), '核对书目').click()
  const options = matches(page).locator('.list-row')
  await expect(options).toHaveCount(2)
  const selected = options.filter({ hasText: '10.7777/two' })
  await expect(selected).toContainText('Tan')
  await expect(selected).toContainText('2023')
  await selected.click()
  await expect(pair(page)).toContainText('10.7777/two')
  await attach(page)
  const after = await project(page)
  expect(after.papers[0]).toMatchObject({
    title: '同题试验',
    authors: 'Tan',
    year: '2023',
    doi: '10.7777/two',
  })
  expect(after.candidates).toEqual(kept.filter((item) => item.doi !== '10.7777/two'))
})

test('返回原文件的滚动位置，重启后恢复全文不会带回临时检索', async ({ page }) => {
  const records = Array.from({ length: 25 }, (_, i) => ris('待核记录' + i, '10.7777/review' + i))
  await file(page, records)
  const d = discover(page)
  const list = d.locator('.lib-options')
  const item = row(d, '待核记录18')
  await button(item, '补充全文').scrollIntoViewIfNeeded()
  const top = await list.evaluate((node) => node.scrollTop)
  expect(top).toBeGreaterThan(0)
  await button(item, '补充全文').click()
  await attach(page)
  await button(page, '返回发现文献').click()
  await expect(button(item, '打开全文')).toBeVisible()
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeCloseTo(top, 0)
  await button(item, '打开全文').click()
  await expect(button(page, '返回发现文献')).toBeVisible()
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await expect(button(page, '返回发现文献')).toHaveCount(0)
})
