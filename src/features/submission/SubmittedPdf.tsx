import { useRef, useState } from 'react'
import { Download, Paperclip } from 'lucide-react'
import { WarningNote } from '../../shared/ui'
import type { Draft, EditProject, Project, Snapshot, Submission } from '../../shared/model'
import { ProofPreview } from '../writing/ProofPreview'
import { useCompile } from '../writing/useCompile'
import { database } from '../workspace/storage'
import { importOne } from '../workspace/usePapers'
import { downloadPackage } from '../tools/packages'
import { hasFrozenPapers } from './citations'
import { archived } from './revisions'

type Props = { project: Project; entry: Submission; copy: Snapshot; edit: EditProject; locked: boolean }
type Pdf = NonNullable<Submission['submittedPdf']>

function FrozenPdf({ pdf, title }: { pdf: Pdf; title: string }) {
  const [bytes, set] = useState<Uint8Array>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  async function load(save: boolean) {
    if (busy) return
    wait(true)
    fail('')
    try {
      const data = bytes ?? (await database.readPdf(pdf.id))
      if (data.length !== pdf.size) throw Error()
      if (save) await downloadPackage('pdf', data, title + '-送审稿')
      else set(data)
    } catch {
      fail(save ? '无法导出送审 PDF。' : '无法读取送审 PDF，请检查项目备份。')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="row wrap">
        <span className="muted fill" title={'SHA-256 ' + pdf.id}>
          {pdf.origin === 'compiled' ? '本机排版' : '外部定稿'} ·{' '}
          {new Date(pdf.created).toLocaleDateString('zh-CN')}
        </span>
        <button className="btn" disabled={busy} onClick={() => (bytes ? set(undefined) : void load(false))}>
          {bytes ? '收起 PDF' : '查看送审 PDF'}
        </button>
        <button className="ghost" disabled={busy} onClick={() => void load(true)}>
          <Download />
          导出 PDF
        </button>
      </div>
      {bytes && <ProofPreview bytes={bytes} />}
      {error && <div role="alert">{error}</div>}
    </>
  )
}

export function SubmittedPdf({ project, entry, copy, edit, locked }: Props) {
  if (entry.submittedPdf) return <FrozenPdf pdf={entry.submittedPdf} title={copy.title} />
  if (locked) return null
  return <AttachPdf project={project} entry={entry} edit={edit} copy={copy} />
}

function AttachPdf({ project, entry, copy, edit }: Omit<Props, 'locked'>) {
  // Layout is based on the frozen text and bibliography, independent of later edits.
  const draft: Draft = {
    id: copy.id,
    title: copy.title,
    tex: copy.tex,
    texProject: copy.texProject,
    blocks: copy.blocks,
    versions: [],
    frozenPapers: copy.papers,
    frozenRuns: copy.runs,
  }
  const compiler = useCompile({ ...project, papers: [], removedPapers: [] }, draft)
  const [mode, choose] = useState<'file' | 'compiled'>()
  const [external, set] = useState<Uint8Array>()
  const [ready, accept] = useState(false)
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const data = mode === 'file' ? external : mode === 'compiled' ? compiler.proof?.bytes : undefined
  const busy = pending || !!compiler.busy
  const canCompile = compiler.desktop && hasFrozenPapers(copy)
  function reset() {
    fail('')
    accept(false)
    choose(undefined)
    set(undefined)
  }
  async function read(file: File) {
    reset()
    if (file.size > 128 * 1024 * 1024) {
      fail('单份 PDF 不能超过 128 MiB。')
      return
    }
    wait(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (!new TextDecoder().decode(bytes.subarray(0, 8)).startsWith('%PDF-')) throw Error()
      set(bytes)
      choose('file')
    } catch {
      fail('无法读取文件，请选择有效的 PDF。')
    } finally {
      wait(false)
    }
  }
  async function attach() {
    if (!mode || !data || !ready || busy) return
    wait(true)
    fail('')
    try {
      const { id, size } = await importOne(
        new File([new Uint8Array(data)], 'submission.pdf', { type: 'application/pdf' }),
      )
      const pdf: Pdf = { id, size, created: Date.now(), origin: mode }
      edit((p) => {
        const target = p.submissions.find((s) => s.id === entry.id)
        if (target?.snapshot?.id === copy.id && !target.submittedPdf && !archived(p, entry.id))
          target.submittedPdf = pdf
      })
    } catch {
      fail('归档失败，请检查 PDF 和存储空间。')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        aria-label="选择送审 PDF"
        hidden
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void read(file)
        }}
      />
      {!data && (
        <div className="row wrap">
          <button className="btn" disabled={busy} onClick={() => input.current?.click()}>
            <Paperclip />
            关联送审 PDF
          </button>
          {canCompile && (
            <button
              className="ghost"
              disabled={busy}
              onClick={() => {
                reset()
                choose('compiled')
                void compiler.compile()
              }}
            >
              排版送审稿
            </button>
          )}
          {compiler.busy && <span role="status">{compiler.busy}</span>}
        </div>
      )}
      {data && (
        <>
          <ProofPreview bytes={data} onReady={accept} />
          {mode === 'compiled' && compiler.proof?.warnings.map((w) => <div key={w}>{w}</div>)}
          <WarningNote id="proof-archive-risk" title="归档后本轮 PDF 不可替换。">
            请核对{mode === 'file' ? '所选文件与本轮送审稿是否一致' : '排版结果'}。
          </WarningNote>
          <div className="actions">
            <button className="btn" disabled={busy} onClick={reset}>
              取消
            </button>
            <button
              className="btn primary"
              aria-describedby="proof-archive-risk"
              disabled={busy || !ready}
              onClick={() => void attach()}
            >
              确认归档
            </button>
          </div>
        </>
      )}
      {mode === 'compiled' && compiler.error && <div role="alert">{compiler.error}</div>}
      {error && <div role="alert">{error}</div>}
    </>
  )
}
