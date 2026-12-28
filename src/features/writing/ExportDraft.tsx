import { useState } from 'react'
import { X } from 'lucide-react'
import type { Project, Draft } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { download } from '../../shared/files'
import { downloadPackage } from '../tools/packages'
import { asBib, asMarkdown, asTex } from './shared'

type Props = { project: Project; draft: Draft; onClose: () => void }
export function ExportDraft({ project, draft: d, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const illustrated = d.blocks.some((b) => b.figure)
  const single = (ext: string, data: string) => {
    download(d.title + '.' + ext, data)
    onClose()
  }
  async function save() {
    setBusy(true)
    setError('')
    try {
      const { exportDraft } = await import('../tools/exportProject')
      await downloadPackage('zip', await exportDraft(project, d), d.title)
      onClose()
    } catch (e) {
      setError(typeof e === 'string' ? e : e instanceof Error ? e.message : '文稿打包失败。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title="导出文稿"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <button className="list-row" disabled={busy} onClick={() => void save()}>
        {busy ? '正在打包…' : illustrated ? '文稿包（含插图与书目）' : '文稿包（TeX、Markdown、BibTeX）'}
      </button>
      <button className="list-row" disabled={busy} onClick={() => single('tex', asTex(project, d))}>
        {illustrated ? 'LaTeX（不含插图）' : 'LaTeX（含参考文献）'}
      </button>
      <button className="list-row" disabled={busy} onClick={() => single('md', asMarkdown(project, d))}>
        {illustrated ? 'Markdown（不含插图）' : 'Markdown'}
      </button>
      <button
        className="list-row"
        disabled={busy || !asBib(project, d)}
        onClick={() => single('bib', asBib(project, d))}
      >
        BibTeX 书目
      </button>
      {error && <div role="alert">{error}</div>}
      <button className="btn" disabled={busy} onClick={onClose}>
        <X />
        取消
      </button>
    </Dialog>
  )
}
