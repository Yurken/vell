import { openSkill } from './openSkill'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { project } from './assistantFixture'

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const slug = 'Demo-Lab/Research_Code'
const url = 'https://github.com/' + slug
const github = (p: Page) => dialog(p, 'GitHub 项目')
const input = (p: Page) => github(p).getByLabel('关键词或仓库地址')
const form = (p: Page) => p.getByRole('dialog', { name: /^(记录实验|筹备实验)$/ })
const run = (p: Page) => dialog(p, '运行记录')
const opened = (p: Page) => p.evaluate(() => document.body.dataset.testOpened)

test.beforeEach(async ({ page }) => {
  // All external opens are intercepted locally, including the browser search fallback.
  await page.addInitScript(() => {
    window.open = (url) => {
      document.body.dataset.testOpened = String(url)
      return null
    }
  })
  await page.goto('/')
  await button(page.locator('#left'), '实验').click()
  await openSkill(page, 'GitHub 项目')
})

test('粘贴仓库地址筹备实验，登记实测后同名记录可区分，重启能回查规范仓库', async ({ page: p }) => {
  await input(p).fill(url + '.git/?secret=private-link#readme')
  await input(p).press('Enter')
  expect(await opened(p)).toBeUndefined()
  await button(github(p), '筹备实验').click()
  await expect(form(p).getByLabel('实验名称')).toHaveValue(slug)
  await expect(form(p).getByLabel('实验状态')).toHaveValue('计划中')
  await expect(form(p).getByLabel('代码仓库或目录')).toHaveValue(url)
  await form(p).getByLabel('预期结果', { exact: true }).fill('预估 70%')
  await form(p).getByLabel('运行日志').fill('private-log')
  await button(form(p), '保存记录').click()
  const first = await project(p)
  expect(first.runs).toHaveLength(1)
  expect(first.runs[0]).toMatchObject({ repository: url, name: slug, status: '计划中' })
  expect(JSON.stringify(first)).not.toContain('private-link')
  await openSkill(p, 'GitHub 项目')
  await input(p).fill(slug.toLowerCase())
  await expect(github(p)).not.toContainText('private-log')
  await github(p)
    .getByRole('button', { name: /计划中/ })
    .click()
  await expect(run(p)).toContainText('预估 70%')
  await button(run(p), '登记结果').click()
  const outcome = dialog(p, '登记结果')
  await expect(outcome.getByLabel('代码仓库或目录')).toHaveValue(url)
  await expect(outcome.getByLabel('结果', { exact: true })).toHaveValue('')
  await outcome.getByLabel('实验名称').fill(slug)
  await outcome.getByLabel('结果', { exact: true }).fill('实际 74%')
  await button(outcome, '保存记录').click()
  await expect(run(p)).toContainText('实际 74%')
  const saved = await project(p)
  expect(saved.runs[0]).toMatchObject({ repository: url, result: '实际 74%', previousId: first.runs[0].id })
  await p.reload()
  await openSkill(p, 'GitHub 项目')
  await expect(button(github(p), '筹备实验')).toHaveCount(1)
  await expect(github(p).getByRole('button', { name: /第 1 次.*计划中/ })).toBeVisible()
  await github(p)
    .getByRole('button', { name: /第 2 次.*已记录/ })
    .click()
  await expect(run(p)).toContainText('实际 74%')
  expect(await opened(p)).toBeUndefined()
  await button(run(p), '打开 GitHub 仓库 · ' + slug).click()
  expect(await opened(p)).toBe(url)
})

test('无效地址不能转为搜索或记录，取消不建实验，检索词只在主动提交时交给浏览器', async ({ page: p }) => {
  for (const address of [
    'https://user:secret@github.com/owner/repo',
    'https://github.com.evil.example/owner/repo',
    'https://github.com/settings/profile',
    'https://github.com/owner/repo/issues',
    '/Users/me/private-code',
  ]) {
    await input(p).fill(address)
    await expect(github(p).getByRole('alert')).toBeVisible()
    await expect(button(github(p), '搜索 GitHub')).toBeDisabled()
    await expect(button(github(p), '记录实验')).toHaveCount(0)
    await input(p).press('Enter')
  }
  expect(await opened(p)).toBeUndefined()
  await input(p).fill(slug)
  await button(github(p), '记录实验').click()
  await expect(form(p).getByLabel('代码仓库或目录')).toHaveValue(url)
  await button(form(p), '取消').click()
  expect((await project(p)).runs).toEqual([])
  await openSkill(p, 'GitHub 项目')
  await input(p).fill('科研 数据')
  expect(await opened(p)).toBeUndefined()
  await button(github(p), '搜索 GitHub').click()
  expect(await opened(p)).toBe(
    'https://github.com/search?type=repositories&q=' + encodeURIComponent('科研 数据'),
  )
})
