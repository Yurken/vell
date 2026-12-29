import { openSkill } from './openSkill'
import { test, expect, type Page } from '@playwright/test'
import type { Legacy } from '../src/features/backup/legacyShared'
import { mockLegacyAttachments } from './legacyAttachmentMock'
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()

test('快照附件迁移后按原记录插图和回查，未关联项留在旧库', async ({ page: p }) => {
  await p.goto('/')
  await mockLegacyAttachments(p, (image): Legacy['rows'] => ({
    experiment_records: [
      { id: 'base', title: '训练', result: '主实验结果' },
      { id: 'other', title: '对照组' },
    ],
    experiment_snapshots: [
      { id: 'first', experiment_id: 'base', title: '初始', result_snapshot: '第一轮结果' },
      { id: 'second', experiment_id: 'base', title: '收敛', result_snapshot: '第二轮结果' },
    ],
    experiment_attachments: [
      { ...image, snapshot_id: 'first', label: '初始曲线' },
      { ...image, id: 'two', snapshot_id: 'second' },
      {
        id: 'orphan',
        experiment_id: 'base',
        snapshot_id: 'absent',
        label: '无效图',
        attachmentIssue: 'missingSnapshot',
      },
      {
        id: 'mismatch',
        experiment_id: 'other',
        snapshot_id: 'first',
        label: '错配图',
        attachmentIssue: 'snapshotMismatch',
      },
    ],
  }))
  await openSkill(p, '备份与恢复')
  await p.getByLabel(/experiment_attachments/).check()
  await btn(p, '选择小妍数据库').click()
  await p.getByText('实验附件 · 可导入 2 / 4').click()
  const dialog = p.getByRole('dialog')
  await expect(dialog).toContainText('训练 · 快照 · 初始 / 初始曲线.png')
  await expect(dialog).toContainText('训练 · 快照 · 收敛 / 损失曲线.png')
  await p.getByLabel('只看未导入项').check()
  await expect(dialog).toContainText('缺少所属快照')
  await expect(dialog).toContainText('快照与所属实验不符')
  await btn(p, '导出核对清单').click()
  const report = await p.evaluate(() => sessionStorage.getItem('rehearsal'))
  expect(report).toContain('快照与所属实验不符')
  expect(report).not.toContain('第二轮结果')
  await btn(p, '确认导入副本').click()
  await expect(p.locator('#left .proj')).toContainText('试迁移')
  await p.reload()
  await nav(p, '实验')
  await btn(p, '训练').click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: /插图入稿/ })).toHaveCount(0)
  await p.keyboard.press('Escape')
  await btn(p, '训练 · 快照 · 收敛').click()
  await btn(p, '插图入稿 损失曲线.png').click()
  await btn(p, '插入图片').click()
  await expect(p.locator('.manuscript img')).toBeVisible()
  await expect(p.locator('.save-state')).toHaveText('已保存到本机')
  await p.reload()
  await p
    .locator('.manuscript')
    .getByRole('button', { name: /训练 · 快照 · 收敛/ })
    .click()
  await expect(dialog).toContainText('第二轮结果')
  await expect(btn(p, '预览 损失曲线.png')).toBeVisible()
  await expect(btn(p, '预览 初始曲线.png')).toHaveCount(0)
})
