import { useEffect, useMemo, useState } from 'react'
import { Columns2, FlaskConical, Rows2 } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import type { LocalDirectory } from '../experiments/useExperimentDirectory'
import { runGit, type Selection, type Repository } from './repository'
import { pairLines, parsePatch, type Line } from './patch'

function Code({ line, side }: { line?: Line; side?: 'old' | 'next' }) {
  const meta = line?.kind === 'meta' || line?.kind === 'file'
  return (
    <div className={'git-code ' + (line?.kind ?? 'gap')}>
      {!meta &&
        (side ? (
          <i>{line?.[side]}</i>
        ) : (
          <>
            <i>{line?.old}</i>
            <i>{line?.next}</i>
          </>
        ))}
      <span>{line?.text}</span>
    </div>
  )
}

function Patch({ lines, split }: { lines: Line[]; split: boolean }) {
  const visible = lines.slice(0, 4000)
  return (
    <div className="git-patch scroller" tabIndex={0} aria-label="差异内容">
      {!lines.length && <div className="empty">没有文本差异</div>}
      {split ? (
        <div className="git-pairs">
          {pairLines(visible).map(({ left, right }, i) =>
            left?.kind === 'meta' || left?.kind === 'file' ? (
              <Code key={i} line={left} />
            ) : (
              <div className="git-pair" key={i}>
                <Code line={left} side="old" />
                <Code line={right} side="next" />
              </div>
            ),
          )}
        </div>
      ) : (
        <div className="git-unified">
          {visible.map((line, i) => (
            <Code key={i} line={line} />
          ))}
        </div>
      )}
      {visible.length < lines.length && (
        <p className="git-notice hint">
          <strong>仅预览前 4000 行。</strong>请在终端查看完整差异。
        </p>
      )}
    </div>
  )
}

type Props = {
  dir: LocalDirectory
  repo: Repository
  selection: Selection
  split: boolean
  toggle: () => void
  recordRevision: (hash: string) => void
}

export function GitDiff({ dir, repo, selection, split, toggle, recordRevision }: Props) {
  const [patch, setPatch] = useState<string>()
  const [error, setError] = useState('')
  const commit = selection.action === 'show' && repo.history.find((h) => h.hash === selection.hash)
  const file = selection.action === 'diff' && repo.changes.find((c) => c.path === selection.path)
  const { added, removed, lines } = useMemo(() => parsePatch(patch ?? ''), [patch])
  useEffect(() => {
    let closed = false
    const load = window.setTimeout(() => {
      void runGit(dir, selection, repo.revision)
        .then((value) => {
          if (!closed && 'patch' in value) {
            setError('')
            setPatch(value.patch)
          }
        })
        .catch((e: Error) => {
          if (!closed) setError(e.message)
        })
    }, 65)
    return () => {
      closed = true
      window.clearTimeout(load)
    }
  }, [dir, repo.revision, selection])

  return (
    <section className="git-diff" aria-label="更改预览">
      <div className="git-diff-header">
        <div className="row">
          <h3 className="fill">
            {commit
              ? commit.subject
              : file && (file.original ? file.original + ' → ' + file.path : file.path)}
          </h3>
          {patch && (
            <span className="git-tally">
              <span className="good">+{added}</span> <span className="red">−{removed}</span>
            </span>
          )}
          {commit && (
            <ToolbarIcon label="用此版本记录实验" onClick={() => recordRevision(commit.hash)}>
              <FlaskConical />
            </ToolbarIcon>
          )}
          <ToolbarIcon label={split ? '切换为行内差异' : '切换为并排差异'} onClick={toggle}>
            {split ? <Rows2 /> : <Columns2 />}
          </ToolbarIcon>
        </div>
        <div className="muted">
          {commit ? (
            <>
              {commit.hash.slice(0, 8)} · {commit.author} · {new Date(commit.time * 1000).toLocaleString()}
            </>
          ) : (
            selection.action === 'diff' &&
            (selection.staged ? '已暂存 · 上次提交 → 暂存区' : '更改 · 暂存区 → 工作区')
          )}
        </div>
      </div>
      {error ? (
        <p role="alert" className="red git-notice">
          {error}
        </p>
      ) : patch === undefined ? (
        <div className="empty" role="status">
          正在读取差异…
        </div>
      ) : (
        <Patch lines={file && lines[0]?.kind === 'file' ? lines.slice(1) : lines} split={split} />
      )}
    </section>
  )
}
