import { openSkill } from './openSkill'
import { expect, test } from '@playwright/test'
import { currentDraft, type Workspace } from '../src/shared/model'

test('按顶层主题预览或合并旧库，确认后同批写入关联稿件与未分组材料', async ({ page }) => {
  await page.goto('/')
  await page.locator('#shell').waitFor()
  const id = 'b'.repeat(64)
  const writes: Workspace[] = []
  await page.exposeFunction('acceptSyntheticLibrary', (data: string) => {
    writes.push(JSON.parse(data))
  })
  await page.evaluate((pdfId) => {
    let reads = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(cmd: string, args: { pdfs: boolean; token?: string; data: string; revision: number }) {
          if (cmd === 'plugin:dialog|open') return 'synthetic.db'
          if (cmd === 'preview_migration') {
            if (++reads > 1 || !args.pdfs) throw Error('不能重复查库')
            const rows = {
              research_interests: [
                { id: 'a', topic: '检索' },
                { id: 'b', topic: '临床' },
                { id: 'c', topic: '语义召回', parent_id: 'a' },
              ],
              papers: [
                {
                  id: 'x',
                  title: '术语匹配',
                  research_interest_id: 'c',
                  pdfId,
                  pdfName: '语义.pdf',
                  pdfSize: '640',
                  doi: '10.1234/clinical',
                },
              ],
              paper_notes: [{ id: 'n', paper_id: 'x', page: '4', content: '先核对', highlight_text: '样本' }],
              writing_drafts: [
                {
                  id: 'd',
                  project_name: '病历分析',
                  research_interest_id: 'b',
                  main_tex: '\\section{方法}\n参照\\cite{Doc}。',
                  bibtex: '@article{Doc, title={术语匹配}, doi={10.1234/clinical}}',
                },
              ],
              knowledge_notes: [{ id: 'f', title: '无归属', content: '记录' }],
            }
            return {
              edition: 'com.researchcopilot.desktop',
              token: 'original',
              bytes: 1234,
              rows,
              counts: Object.fromEntries(Object.entries(rows).map(([k, entries]) => [k, entries.length])),
            }
          }
          if (cmd !== 'apply_migration' || !args.pdfs || args.token !== 'original') throw Error('核对失败')
          await (
            window as unknown as { acceptSyntheticLibrary: (s: string) => Promise<void> }
          ).acceptSyntheticLibrary(args.data)
          return args.revision + 1
        },
      },
    })
  }, id)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await openSkill(page, '备份与恢复')
  await page.getByText('查看默认数据目录').click()
  await button('Windows').click()
  await expect(page.getByLabel('小妍主版默认目录')).toHaveValue('%APPDATA%\\com.researchcopilot.desktop')
  await button('macOS').click()
  await expect(page.getByLabel('小妍独立版默认目录')).toHaveValue(
    '~/Library/Application Support/com.xiaoyan.desktop',
  )
  await page.getByLabel(/读取数据库旁/).check()
  await button('选择小妍数据库').click()
  const dialog = page.getByRole('dialog', { name: '试迁移预览' })
  const split = dialog.getByRole('checkbox', { name: '按顶层研究主题拆分项目' })
  await expect(split).toBeChecked()
  await expect(dialog).toContainText('3 个项目副本')
  await expect(dialog).toContainText('小妍 · 未分组')
  await expect(dialog).toContainText('1 个章节、1 处书目引用')
  await split.uncheck()
  await expect(dialog).toContainText('1 个项目副本')
  await split.check()
  await expect(dialog).toContainText('3 个项目副本')
  expect(writes).toHaveLength(0)
  await button('确认导入副本').click()
  await expect(dialog).toHaveCount(0)
  expect(writes).toHaveLength(1)
  const [initial, a, b, rest] = writes[0].projects
  expect(initial.name).toBe('我的研究')
  expect(a.notes[0].source).toMatchObject({ paperId: id, page: 4 })
  expect(b.notes).toHaveLength(0)
  expect(currentDraft(b).blocks[0]).toMatchObject({ section: true, text: '方法' })
  expect(currentDraft(b).blocks[1]).toMatchObject({ text: '参照。', referenceIds: [id] })
  expect(currentDraft(b).blocks[1].source).toBeUndefined()
  expect(rest.notes[0].text).toContain('无归属')
})
