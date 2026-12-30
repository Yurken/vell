import { expect, test, type Page } from '@playwright/test'
import type { Repository, Request } from '../src/features/git/repository'
import { button, project } from './assistantFixture'

async function fixture(page: Page) {
  await page.goto('/')
  await button(page, 'Git 仓库').waitFor()
  await page.evaluate(() => {
    let bound = false
    let sequence = 0
    const calls: Request[] = []
    const repo: Repository = {
      initialized: false,
      empty: true,
      revision: 'a'.repeat(64),
      head: '',
      branch: '',
      upstream: '',
      ahead: 0,
      behind: 0,
      operation: null,
      branches: [],
      history: [],
      remote: null,
      changes: [],
    }
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string, args: { request: Request; binding: string; revision: string }) {
          const dir = { name: 'test-repository', binding: 'local-repo' }
          if (command === 'experiment_directory') return bound ? dir : null
          if (command === 'bind_experiment_directory') {
            bound = true
            return dir
          }
          if (command === 'forget_experiment_directory') {
            bound = false
            return
          }
          if (command !== 'git_repository' || args.binding !== dir.binding) throw Error('unexpected command')
          const r = args.request
          calls.push(r)
          document.body.dataset.git = JSON.stringify(calls)
          if (r.action !== 'status' && args.revision !== repo.revision) throw Error('stale')
          if (r.action === 'diff') {
            return {
              patch:
                'diff --git a/train.py b/train.py\n@@ -1 +1 @@\n-old\n+' +
                (r.staged ? 'index' : 'working') +
                '\n',
            }
          }
          if (r.action === 'show')
            return { patch: 'diff --git a/report.md b/report.md\n@@ -1 +1 @@\n-old\n+result\n' }
          if (r.action === 'clone') {
            repo.initialized = true
            repo.empty = false
            repo.head = '1'.repeat(40)
            repo.branch = 'main'
            repo.branches = ['main', 'test']
            repo.history = [{ hash: repo.head, author: 'Vell', subject: '记录结果', time: 10000 }]
            repo.upstream = 'origin/main'
            repo.remote = { name: 'origin', branch: 'main', fetchUrl: r.url, pushUrl: r.url }
            repo.changes = [
              {
                path: 'train.py',
                original: null,
                worktree: 'M',
                index: 'M',
                conflict: false,
                submodule: false,
              },
            ]
          } else if (r.action === 'stage') {
            repo.changes[0].worktree = '.'
          } else if (r.action === 'commit') {
            repo.ahead++
            repo.changes = []
          } else if (r.action !== 'status') throw Error('unexpected action')
          repo.revision = String(++sequence).padStart(64, '0')
          return { repository: structuredClone(repo) }
        },
      },
    })
  })
}

test('Git 在本机关联后才读取仓库，区分部分暂存并保留草稿，取消推送不调用 Git', async ({ page }) => {
  await fixture(page)
  await button(page, 'Git 仓库').click()
  await button(page, '关联本机代码目录').click()
  await expect(button(page, '信任并打开')).toBeVisible()
  expect(await page.locator('body').getAttribute('data-git')).toBeNull()
  await button(page, '信任并打开').click()
  await button(page, '克隆仓库').click()
  const url = 'https://example.org/project.git'
  await page.getByLabel('HTTPS 仓库地址').fill(url)
  await button(page, '克隆').click()
  const diff = page.getByLabel('差异内容')
  await expect(diff).toContainText('+working')
  await button(page, '已暂存 · 修改 · train.py').click()
  await expect(diff).toContainText('+index')
  await expect(button(page, '已暂存 · 修改 · train.py')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(diff).toContainText('+working')
  await expect(button(page, '工作区 · 修改 · train.py')).toBeFocused()
  await button(page, '切换为并排差异').click()
  await expect(page.locator('.git-pair')).toHaveCount(1)
  const message = page.getByLabel('提交说明')
  await message.fill('改进训练过程')
  await expect(message).toHaveCSS('outline-style', 'none')
  await button(page, '实验').click()
  await button(page, '管理 Git 仓库').click()
  await expect(message).toHaveValue('改进训练过程')
  await button(page, '暂存 · train.py').click()
  await expect(button(page, '工作区 · 修改 · train.py')).toHaveCount(0)
  await expect(diff).toContainText('+index')
  await button(page, '提交 (1)').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('train.py')
  await page.keyboard.press('Escape')
  await expect(message).toHaveValue('改进训练过程')
  await button(page, '提交 (1)').click()
  await dialog.getByRole('button', { name: '提交', exact: true }).click()
  await expect(message).toHaveValue('')
  await expect(diff).toContainText('+result')
  await button(page, '用此版本记录实验').click()
  await expect(dialog.getByLabel('代码版本', { exact: true })).toHaveValue('1'.repeat(40))
  await expect(dialog.getByLabel('代码仓库或目录')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await button(page, '推送当前分支').click()
  await expect(dialog).toContainText(url)
  await page.keyboard.press('Escape')
  await expect(page.locator('body')).not.toHaveAttribute('data-git', /"push"/)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 780, height: 720 })
  await expect(page.locator('.git-pairs')).toBeVisible()
  for (const selector of ['.git-page', '.git-body', '.git-list', '.git-diff', '.git-patch'])
    expect(
      await page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
  await button(page, '解除目录关联').click()
  await expect(button(page, '关联本机代码目录')).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.locator('#left')).toBeVisible()
  expect(JSON.stringify(await project(page))).not.toMatch(
    /test-repository|local-repo|train\.py|改进训练过程|example\.org/,
  )
})
