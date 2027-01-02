import { useMemo, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ArrowLeftRight } from 'lucide-react'
import type { Paper, Source } from '../../shared/model'
import { TaskPanel, IconButton } from '../../shared/ui'
import { usePdfDocument } from '../reader/usePdfDocument'
import { VersionPage } from '../reader/VersionPage'
import { linked } from './merge'
import type { LibraryProps } from './shared'
import { versionImpact, type VersionAnchor } from './versionImpact'
import { matchVersion, versionIssue } from './versionMatch'
import { useVerifiedOriginal, useVersionReview } from './useVersionReview'
import { VersionUses } from './VersionUses'
import type { VersionPair } from './versionReview'
import './versionReview.css'

type Props = Pick<LibraryProps, 'project' | 'edit' | 'pick'> & { pair: VersionPair; close: () => void }
type Context = Props & { old: Paper; next: Paper; rows: VersionAnchor[]; selected?: VersionAnchor }
function Summary({ error, selected, project, edit, pair, pick, close }: Context & { error: string }) {
  return (
    <>
      <p role="alert">{error}</p>
      {selected?.source.quote && <div className="vr-quote">{selected.source.quote}</div>}
      {selected && (
        <VersionUses key={selected.key} row={selected} {...{ project, edit, pair, pick, close }} />
      )}
    </>
  )
}
type Readable = Context & { first: PDFDocumentProxy; second: PDFDocumentProxy }
function Comparison({ first, second, rows, selected, pair, project, edit, pick, close }: Readable) {
  const { scan, retry } = useVersionReview(first, second, rows, pair)
  const [shownOld, showOld] = useState<Source>()
  const [shownNew, showNew] = useState<Source>()
  const source = selected?.source
  const result = useMemo(
    () => (source && scan?.data ? matchVersion(scan.data, source, pair.to) : undefined),
    [source, scan?.data, pair.to],
  )
  const reason = source && (versionIssue(source) || scan?.error || result?.reason)
  const candidate = result?.candidate
  return (
    <>
      {scan?.stop && (
        <div className="row vr-status" role="status">
          <span className="fill">
            正在核对全文 · {scan.progress} / {scan.total} 页
          </span>
          <button className="ghost" onClick={scan.stop}>
            停止核对
          </button>
        </div>
      )}
      {scan?.error && (
        <div className="row vr-status" role="alert">
          <span className="fill">{scan.error}</span>
          <button className="ghost" onClick={retry}>
            重新核对
          </button>
        </div>
      )}
      {reason && reason !== scan?.error && (
        <div className="vr-status" role="status">
          {candidate ? '' : '需重新定位 · '}
          {reason}
        </div>
      )}
      {source?.quote && <div className="vr-quote">{source.quote}</div>}
      <div className="vr-pair">
        <VersionPage
          key={'old' + selected?.key}
          label="旧版"
          paperId={pair.from}
          pdf={first}
          focus={source}
          onPreview={showOld}
        />
        <VersionPage
          key={'next' + selected?.key + (candidate?.page ?? '')}
          label="新版"
          paperId={pair.to}
          pdf={second}
          focus={candidate}
          onPreview={showNew}
        />
      </div>
      {selected && (
        <VersionUses
          key={selected.key}
          {...{ project, edit, pair, pick, close }}
          row={selected}
          candidate={shownOld === source && shownNew === candidate ? candidate : undefined}
          data={scan?.data}
        />
      )}
    </>
  )
}

function Documents(props: Context & { a: Uint8Array; b: Uint8Array }) {
  const first = usePdfDocument(props.a)
  const second = usePdfDocument(props.b)
  if (first.unlock || second.unlock) return <Summary {...props} error="加密文献请分别打开核对。" />
  const error = first.message || second.message
  if (error) return <Summary {...props} error={error} />
  if (!first.pdf || !second.pdf) return <p role="status">正在打开文献…</p>
  return <Comparison {...props} first={first.pdf} second={second.pdf} />
}

function Review(props: Props & { old: Paper; next: Paper }) {
  const { old, next, project } = props
  const [key, select] = useState('')
  const [limit, show] = useState(60)
  const a = useVerifiedOriginal(old),
    b = useVerifiedOriginal(next)
  const rows = useMemo(() => versionImpact(project, old), [project, old])
  const selected = rows.find((r) => r.key === key) ?? rows[0]
  const error = a?.error ? '旧版' + a.error : b?.error ? '新版' + b.error : ''
  return (
    <div className="vr-body">
      <aside>
        <div className="row">
          <strong className="fill">旧版出处</strong>
          <span className="muted">{rows.length} 处</span>
        </div>
        <div className="scroller vr-list">
          {rows.slice(0, limit).map((r) => {
            const title = r.source.quote || r.uses[0].title || '页码引用'
            const uses = Array.from(new Set(r.uses.map((u) => u.category))).join('、')
            return (
              <button
                className="list-row"
                key={r.key}
                aria-current={r === selected}
                onClick={() => select(r.key)}
              >
                <span className="cut" title={title}>
                  {title}
                </span>
                <span className="muted cut" title={uses}>
                  第 {r.source.page} 页 · {uses}
                </span>
              </button>
            )
          })}
          {!rows.length && <span className="muted">暂无标注或引用</span>}
          {rows.length > limit && (
            <button className="ghost" onClick={() => show(limit + 60)}>
              显示更多
            </button>
          )}
        </div>
      </aside>
      <section className="vr-main">
        {error ? (
          <Summary {...props} rows={rows} selected={selected} error={error} />
        ) : a?.bytes && b?.bytes ? (
          <Documents {...props} a={a.bytes} b={b.bytes} rows={rows} selected={selected} />
        ) : (
          <p role="status">正在核验原件…</p>
        )}
      </section>
    </div>
  )
}
export default function VersionReviewDialog(props: Props) {
  const { project, close } = props
  const [reverse, swap] = useState(false)
  const pair = reverse ? { ...props.pair, from: props.pair.to, to: props.pair.from } : props.pair
  const old = project.papers.find((p) => p.id === pair.from)
  const next = project.papers.find((p) => p.id === pair.to)
  const describe = (p: Paper) => p.fileName + ' · ' + p.id.slice(0, 8)
  return (
    <TaskPanel placement="wide" title="核对版本" onClose={close}>
      {project.id === pair.projectId && old && next && linked(project, pair.from, pair.to) ? (
        <>
          <div className="row vr-heading">
            <span className="fill cut" title={describe(old)}>
              旧版 · {describe(old)}
            </span>
            <IconButton label="交换版本" onClick={() => swap(!reverse)}>
              <ArrowLeftRight />
            </IconButton>
            <span className="fill cut" title={describe(next)}>
              新版 · {describe(next)}
            </span>
          </div>
          <Review {...props} key={old.id} pair={pair} old={old} next={next} />
        </>
      ) : (
        <p role="alert">版本关联已变更，请重新选择。</p>
      )}
    </TaskPanel>
  )
}
