import { useState } from 'react'
import { X } from 'lucide-react'
import type { Project, Draft } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { download } from '../../shared/files'
import { downloadPackage } from '../tools/packages'
import { asBib, asMarkdown, asTex } from './shared'

type Props = { project: Project; draft: Draft; onClose: () => void }
export function ExportDraft({ project, draft: d, onClose }: Props) {
  const [saving, setSaving] = useState<'zip' | 'docx'>()
  const busy = !!saving
  const [error, setError] = useState('')
  const illustrated = d.blocks.some((b) => b.figure)
  const single = (ext: string, data: string) => {
    download(d.title + '.' + ext, data)
    onClose()
  }
  async function save(format: 'zip' | 'docx') {
    if (busy) return
    setSaving(format)
    setError('')
    try {
      const bytes =
        format === 'zip'
          ? await (await import('../tools/exportProject')).exportDraft(project, d)
          : await (await import('../word/export')).exportWord(project, d)
      await downloadPackage(format, bytes, d.title)
      onClose()
    } catch (e) {
      setError(typeof e === 'string' ? e : e instanceof Error ? e.message : '文稿打包失败。')
    } finally {
      setSaving(undefined)
    }
  }
  return (
    <Dialog
      title="导出文稿"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <button className="list-row" disabled={busy} onClick={() => void save('docx')}>
        {saving === 'docx' ? '正在生成 Word…' : 'Word 文稿（.docx）'}
      </button>
      <button className="list-row" disabled={busy} onClick={() => void save('zip')}>
        {saving === 'zip'
          ? '正在打包…'
          : illustrated
            ? '文稿包（含插图与书目）'
            : '文稿包（TeX、Markdown、BibTeX）'}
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
