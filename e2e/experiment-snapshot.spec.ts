import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) =>
  page
    .locator('#left')
    .getByRole('button', { name: new RegExp(name) })
    .first()
    .click()

// Stub only the OS dialog boundary. IndexedDB, edits, backup schema, dialogs,
// citations and reload all run inside an isolated browser workspace.
async function connect(page: Page) {
  await page.evaluate(() => {
    let counter = 0
    let active = ''
    const files = async () => {
      const source = [
        ['src/train.py', 'seed = ' + (counter === 1 ? '4' : '7') + '\ntrain(seed)\n'],
        ['logs/score.csv', 'run,seed,accuracy\n复验,7,0.85\n'],
        ['参数.yaml', 'epochs: 4'],
      ]
      return Promise.all(
        source.map(async ([path, text]) => {
          const bytes = new TextEncoder().encode(text)
          const hash = await crypto.subtle.digest('SHA-256', bytes)
          const sha256 = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
          return { path, text, sha256 }
        }),
      )
    }
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(
          command: string,
          args: {
            paths: string[]
            token: string
            files: { path: string; text: string }[]
          },
        ) {
          const state = document.body.dataset
          if (command === 'choose_code_directory') {
            active = 'grant-' + ++counter
            const listing = (await files()).map(({ path, text, sha256 }) => ({
              path,
              size: new TextEncoder().encode(text).length,
              sha256,
            }))
            return { token: active, files: listing, skipped: 4, truncated: false }
          }
          if (command === 'read_code_files') {
            if (!active || args.token !== active) throw Error('过期授权')
            active = ''
            state.read = args.paths.join('|')
            const items = await files()
            return args.paths.map((path) => items.find((f) => f.path === path))
          }
          if (command === 'release_code_directory') {
            state.released = args.token
            if (args.token === active) active = ''
            return
          }
          if (command === 'export_code_snapshot') {
            state.exported = args.files.map((f) => f.path).join('|')
            return 'Vell-fixture'
          }
          throw Error('意外的宿主请求 ' + command)
        },
      },
    })
  })
}

async function saveSnapshot(page: Page, name: string, withLog = false) {
  await button(page, '选择代码目录').click()
  await expect(button(page, '预览所选文件')).toBeDisabled()
  await page.getByRole('checkbox', { name: 'src/train.py' }).check()
  if (withLog) await page.getByRole('checkbox', { name: 'logs/score.csv' }).check()
  await button(page, '预览所选文件').click()
  await page.getByLabel('快照名称').fill(name)
  await button(page, '保存快照').click()
  await expect(page.getByLabel('当前快照').locator('option:checked')).toHaveText(name)
}

test('只读取勾选文件，快照可离线对比、导入实验并从文稿和回复回查', async ({ page }) => {
  await page.goto('/')
  await nav(page, '实验')
  await connect(page)
  await button(page, '代码快照').click()
  await saveSnapshot(page, '基线')
  await expect(page.locator('body')).toHaveAttribute('data-read', 'src/train.py')
  await expect(page.getByLabel('文件内容')).toContainText('seed = 4')
  await saveSnapshot(page, '复验版', true)
  await expect(page.locator('body')).toHaveAttribute('data-read', 'src/train.py|logs/score.csv')
  await button(page, '导出到新目录').click()
  await expect(page.getByRole('status')).toContainText('Vell-fixture')
  await expect(page.locator('body')).toHaveAttribute('data-exported', 'src/train.py|logs/score.csv')
  await page.keyboard.press('Escape')
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await button(page, '代码快照').click()
  await expect(button(page, '选择代码目录')).toHaveCount(0)
  await page.getByLabel('对比基准').selectOption({ label: '基线' })
  await page.getByRole('button', { name: /src\/train.py/ }).click()
  await expect(page.getByLabel('文件差异')).toContainText('− seed = 4')
  await expect(page.getByLabel('文件差异')).toContainText('+ seed = 7')
  await page.getByRole('button', { name: /logs\/score.csv/ }).click()
  await button(page, '导入此日志').click()
  await button(page, '导入 1 条').click()
  await button(page, '复验').click()
  await page.getByText('代码快照 · 复验版').click()
  await expect(page.getByLabel('文件内容')).toContainText('0.85')
  await button(page, '用于文稿').click()
  await button(page, '插入段落').click()
  await page.locator('.manuscript').getByText('实验 · 复验', { exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('代码快照 · 复验版')
  await page.keyboard.press('Escape')
  await nav(page, '投稿')
  await button(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('Vell Test')
  await button(page, '保存投稿').click()
  await button(page, '添加意见').click()
  await page.getByLabel('审稿意见原文').fill('请给出复验结果。')
  await button(page, '保存意见').click()
  await page.getByLabel('关联实验').selectOption({ label: '复验' })
  await button(page, '引用到回复').click()
  await expect(page.getByLabel('回复草稿')).toHaveValue(/0.85/)
  await button(page, '查看记录').click()
  await page.getByText('代码快照 · 复验版').click()
  await page.getByRole('button', { name: /src\/train.py/ }).click()
  await expect(page.getByLabel('文件内容')).toContainText('seed = 7')
})

test('取消即释放目录，已关联实验的快照受保护', async ({ page }) => {
  await page.goto('/')
  await nav(page, '实验')
  await connect(page)
  await button(page, '代码快照').click()
  await button(page, '选择代码目录').click()
  await button(page, '取消').click()
  await expect(page.locator('body')).toHaveAttribute('data-released', 'grant-1')
  await expect(page.locator('body')).not.toHaveAttribute('data-read', /.+/)
  await saveSnapshot(page, '对照条件')
  await button(page, '用此快照记录实验').click()
  await expect(page.getByLabel('关联代码快照').locator('option:checked')).toHaveText('对照条件')
  await page.getByLabel('实验名称').fill('对照条件实验')
  await button(page, '保存记录').click()
  await button(page, '代码快照').click()
  await expect(button(page, '删除快照')).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: '对照条件实验' }).click()
  await expect(page.getByRole('dialog', { name: '运行记录' })).toContainText('代码快照 · 对照条件')
})
