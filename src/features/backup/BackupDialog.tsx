import { Archive, ArchiveRestore, Database } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { useBackup } from './useBackup'
import { DraftPicker } from './DraftPicker'
import { WebDavPanel } from './WebDavPanel'
import { BackupProjects } from './BackupProjects'
import { BackupPreview } from './BackupPreview'
import { LegacyLocations } from './LegacyLocations'
import { useInitialFile } from '../imports/useInitialFile'

export function BackupDialog({ onClose, initial }: { onClose: () => void; initial?: File | string }) {
  const b = useBackup(onClose)
  useInitialFile(initial, b.read)
  const p = b.preview
  const title = b.drafts.draft
    ? '恢复工作区草稿'
    : p?.legacy
      ? '试迁移预览'
      : p?.manuscript
        ? '导入文稿'
        : p
          ? '恢复预览'
          : '备份与恢复'
  const selection = b.exportSelection
  const disabled = !selection.selected.size || !!selection.error
  return (
    <Dialog title={title} onClose={b.close}>
      {b.drafts.draft ? (
        <DraftPicker
          draft={b.drafts.draft}
          busy={!!b.busy}
          verify={b.drafts.verify}
          cancel={b.drafts.cancel}
        />
      ) : p ? (
        <BackupPreview backup={b} />
      ) : (
        <>
          <BackupProjects selection={selection} busy={!!b.busy} />
          <div className="muted backup-privacy">
            备份包含所选项目的文献、送审
            PDF、实验附件、代码快照、项目记忆和对话。模型设置与密钥留在本机。备份文件未加密。
          </div>
          <div className="row wrap">
            <button className="btn primary" disabled={!!b.busy || disabled} onClick={b.save}>
              <Archive />
              创建备份
            </button>
            <button
              className="btn"
              disabled={!!b.busy}
              onClick={() => (b.desktop ? void b.read() : b.input.current?.click())}
            >
              <ArchiveRestore />
              选择备份
            </button>
            <button className="btn" disabled={!!b.busy} onClick={() => b.drafts.input.current?.click()}>
              恢复草稿
            </button>
            <input
              hidden
              ref={b.drafts.input}
              type="file"
              accept=".json"
              aria-label="选择工作区草稿"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void b.drafts.read(file)
              }}
            />
            <input
              ref={b.input}
              hidden
              type="file"
              accept=".vell"
              aria-label="选择备份文件"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void b.read(file)
              }}
            />
          </div>
          {b.desktop && (
            <>
              <div className="sep" />
              <strong>小妍试迁移</strong>
              <div>关闭小妍后，选择 research_copilot.db 或 xiaoyan.db 副本。只读检查，确认后导入新项目。</div>
              <LegacyLocations />
              <label className="row">
                <input
                  type="checkbox"
                  disabled={!!b.busy}
                  checked={b.pdfs}
                  onChange={(e) => b.setPdfs(e.target.checked)}
                />
                读取数据库旁 papers 文件夹中的关联 PDF
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  disabled={!!b.busy}
                  checked={b.attachments}
                  onChange={(e) => b.setAttachments(e.target.checked)}
                />
                同时读取 experiment_attachments 文件夹中的实验附件
              </label>
              <div className="row">
                <button className="btn" disabled={!!b.busy} onClick={b.migrate}>
                  <Database />
                  选择小妍数据库
                </button>
              </div>
              <div className="sep" />
              <WebDavPanel
                cannotUpload={disabled}
                busy={!!b.busy}
                upload={b.upload}
                list={b.list}
                preview={b.remote}
              />
            </>
          )}
        </>
      )}
      {(b.busy || b.notice) && (
        <div className="muted" role="status">
          {b.busy || b.notice}
        </div>
      )}
      {b.error && <div role="alert">{b.error}</div>}
    </Dialog>
  )
}
