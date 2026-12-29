import { useState } from 'react'
import { X } from 'lucide-react'
import type { Project, Draft } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { download } from '../../shared/files'
import { downloadPackage } from '../tools/packages'
import { asMarkdown } from './shared'
import { asBib } from './texWriter'
import { ManuscriptCopyDialog } from './ManuscriptCopyDialog'
import { inlineFigures } from './figures'

type Props = { project: Project; draft: Draft; onClose: () => void }
type Format = 'zip' | 'docx' | 'tex' | 'md'
export function ExportDraft({ project, draft: d, onClose }: Props) {
  const [saving, setSaving] = useState<Format>()
  const [copy, setCopy] = useState(false)
  const busy = !!saving
  const [error, setError] = useState('')
  const illustrated = d.blocks.some((b) => b.figure || b.image)
  const single = (ext: string, data: string) => {
    download(d.title + '.' + ext, data)
    onClose()
  }
  async function save(format: Format) {
    if (busy) return
    setSaving(format)
    setError('')
    try {
      if (format === 'tex') await (await import('../tools/exportProject')).exportTexSource(project, d)
      else if (format === 'md')
        download(d.title + '.md', asMarkdown(project, d, await inlineFigures(d)), 'text/markdown')
      else {
        const bytes =
          format === 'zip'
            ? await (await import('../tools/exportProject')).exportDraft(project, d)
            : await (await import('../word/export')).exportWord(project, d)
        await downloadPackage(format, bytes, d.title)
      }
      onClose()
    } catch (e) {
      setError(typeof e === 'string' ? e : e instanceof Error ? e.message : '文稿打包失败。')
    } finally {
      setSaving(undefined)
    }
  }
  if (copy)
    return <ManuscriptCopyDialog project={project} draft={d} back={() => setCopy(false)} done={onClose} />
  return (
    <Dialog
      title="导出文稿"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <button className="list-row" disabled={busy} onClick={() => setCopy(true)}>
        可编辑文稿（.vell）
      </button>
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
      <button className="list-row" disabled={busy} onClick={() => void save('tex')}>
        {saving === 'tex' ? '正在导出 TeX…' : illustrated ? 'LaTeX（含插图，ZIP）' : 'LaTeX（含参考文献）'}
      </button>
      <button className="list-row" disabled={busy} onClick={() => void save('md')}>
        {saving === 'md' ? '正在导出 Markdown…' : illustrated ? 'Markdown（内嵌插图）' : 'Markdown'}
      </button>
      <button
        className="list-row"
        disabled={busy || !asBib(project, d)}
        onClick={() => single('bib', asBib(project, d))}
      >
        BibTeX 书目
      </button>
      {d.blocks.some((b) => b.image) && (
        <p className="muted">Word 和 TeX 会按比例缩小超限插图的副本，保留原图。</p>
      )}
      {error && <div role="alert">{error}</div>}
      <button className="btn" disabled={busy} onClick={onClose}>
        <X />
        取消
      </button>
    </Dialog>
  )
}
