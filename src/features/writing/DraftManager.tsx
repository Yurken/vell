import { useInitialFile } from '../imports/useInitialFile'
import { useRef, useState } from 'react'
import { Plus, FileUp } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { newDraft, type EditProject, type Project } from '../../shared/model'
import { readText, addManuscript, type ImportPreview } from './importText'

type Props = { initial?: File; project: Project; edit: EditProject; close: (changed?: boolean) => void }
export function DraftManager({ initial, project, edit, close }: Props) {
  const [busy, wait] = useState(false)
  const [preview, show] = useState<ImportPreview>()
  const [error, fail] = useState('')
  const [title, name] = useState('')
  const input = useRef<HTMLInputElement>(null)
  async function load(file: File) {
    wait(true)
    fail('')
    try {
      const word = /\.docx$/i.test(file.name)
      const tex = /\.tex$/i.test(file.name)
      if (!word && !tex && !/\.txt$/i.test(file.name))
        throw Error('请选择 TeX、DOCX 或 TXT 文件。Markdown 文件请在笔记中导入。')
      if (file.size > (word ? 32 : 2) * 1024 ** 2) throw Error('Word 文稿最多 32 MiB，文本文件最多 2 MiB。')
      const bytes = new Uint8Array(await file.arrayBuffer())
      const data = word
        ? (await import('../word/read')).readWord(bytes)
        : readText(bytes, tex ? 'tex' : 'text')
      if (!data.blocks.length) throw Error('未找到可导入的正文。')
      if (data.blocks.length > 3000) throw Error('段落超过 3000 个，请拆分后再导入。')
      name((data.title || file.name.replace(/\.[^.]+$/, '')).slice(0, 250))
      show(data)
    } catch (e) {
      fail(e instanceof Error ? e.message : '读取失败，请检查文件。')
    } finally {
      wait(false)
    }
  }
  useInitialFile(initial, load)
  const cancel = () => {
    if (initial) return close()
    show(undefined)
    fail('')
  }
  if (preview)
    return (
      <Dialog title="导入文稿" onClose={cancel}>
        <label>
          文稿标题
          <input className="field" value={title} onChange={(e) => name(e.target.value)} maxLength={250} />
        </label>
        <div className="muted">
          共 {preview.blocks.length} 段 · {preview.blocks.filter((x) => x.section).length} 个章节
        </div>
        {preview.warnings.map((text, i) => (
          <p key={i} className="muted">
            {text}
          </p>
        ))}
        <div className="scroller draft-import">
          {preview.blocks
            .slice(0, 60)
            .map(({ section, text }, i) => (section ? <h3 key={i}>{text}</h3> : <p key={i}>{text}</p>))}
          {preview.blocks.length > 60 && <p className="hint">仅预览前 60 段</p>}
        </div>
        <div className="actions">
          <button className="btn" onClick={cancel}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!title.trim()}
            onClick={() => {
              edit((p) => {
                addManuscript(p, preview, title)
              })
              close(true)
            }}
          >
            导入为新文稿
          </button>
        </div>
      </Dialog>
    )
  if (initial)
    return (
      <Dialog title="导入文稿" onClose={cancel}>
        {error ? <p role="alert">{error}</p> : <span className="muted">正在读取…</span>}
        <div className="actions">
          <button className="btn" onClick={cancel}>
            取消
          </button>
        </div>
      </Dialog>
    )
  return (
    <Dialog title="项目文稿" onClose={() => close()}>
      <div className="scroller results">
        {project.drafts.map((item) => (
          <button
            key={item.id}
            aria-label={item.title}
            aria-current={item.id === project.draftId ? 'true' : undefined}
            aria-describedby={'draft-info-' + item.id}
            className="list-row"
            disabled={busy}
            onClick={() => {
              edit((p) => {
                p.draftId = item.id
              })
              close(true)
            }}
          >
            <span className="cut fill">{item.title}</span>
            <span className="muted" id={'draft-info-' + item.id}>
              {item.id === project.draftId ? '当前文稿' : item.blocks.length + ' 段'}
            </span>
          </button>
        ))}
      </div>
      <input
        ref={input}
        hidden
        type="file"
        aria-label="选择要导入的文稿"
        accept=".tex,.docx,.txt"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void load(file)
        }}
      />
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => input.current?.click()}>
          <FileUp />
          {busy ? '正在读取…' : '导入文稿'}
        </button>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() => {
            edit((p) => {
              const created = newDraft('新文稿 ' + (p.drafts.length + 1))
              p.drafts.push(created)
              p.draftId = created.id
            })
            close(true)
          }}
        >
          <Plus />
          新建文稿
        </button>
      </div>
    </Dialog>
  )
}
