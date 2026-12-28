import { useState } from 'react'
import type { Project } from '../../shared/model'

type Props = { project: Project; busy: boolean; save: (attach: boolean) => void }

export function ProjectPackage({ project, busy, save }: Props) {
  const [attach, setAttach] = useState(false)
  return (
    <>
      <p>
        {project.name} · {project.papers.length} 篇文献 · {project.notes.length} 条笔记 ·{' '}
        {project.runs.length} 次实验 · {project.drafts.length} 篇文稿
      </p>
      <label className="row">
        <input
          type="checkbox"
          checked={attach}
          disabled={busy}
          onChange={(e) => setAttach(e.target.checked)}
        />
        附带 PDF 原件
      </label>
      <p>
        从 README.md 查阅研究计划、书目、笔记、实验结果、文稿及出处中的摘录原句。对话、密钥和原始日志不导出。
      </p>
      {(project.runs.some((r) => r.attachments?.length) ||
        project.drafts.some((d) => d.blocks.some((b) => b.image))) && (
        <p>实验附件仅导出已插入文稿的图片。需要保留全部附件时，请使用「备份与恢复」。</p>
      )}
      <button className="btn primary" disabled={busy} onClick={() => save(attach)}>
        导出 ZIP
      </button>
    </>
  )
}
