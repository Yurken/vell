import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, File, GitCommitHorizontal, Minus, Plus } from 'lucide-react'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import type { LocalDirectory } from '../experiments/useExperimentDirectory'
import { GitDiff } from './GitDiff'
import {
  currentView,
  saveView,
  staged,
  working,
  type Change,
  type Repository,
  type Request,
  type Selection,
} from './repository'

const codes: Record<string, string> = {
  '?': '未跟踪',
  A: '新增',
  M: '修改',
  D: '删除',
  T: '类型更改',
  R: '重命名',
  C: '复制',
  U: '冲突',
}
type GroupProps = { name: string; count: number; children: ReactNode; action?: ReactNode }
function Group({ name, count, children, action }: GroupProps) {
  const [open, setOpen] = useState(true)
  if (!count) return null
  return (
    <section className="git-group" aria-label={name}>
      <div className="git-group-header row">
        <button className="fill" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown /> : <ChevronRight />}
          {name}
          <span className="muted">{count}</span>
        </button>
        {action}
      </div>
      {open && children}
    </section>
  )
}

function navigate(e: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
  const list = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.git-item'))
  const index = list.indexOf(e.target as HTMLButtonElement)
  if (index < 0) return
  e.preventDefault()
  const next = list[index + (e.key === 'ArrowUp' ? -1 : 1)]
  next?.focus()
  next?.click()
}

function selectedItem(repo: Repository, selection?: Selection): Selection | undefined {
  if (selection?.action === 'show' && repo.history.some((c) => c.hash === selection.hash)) return selection
  if (selection?.action === 'diff') {
    const matches = repo.changes.filter((c) => c.path === selection.path)
    const item = matches.find(selection.staged ? staged : working) ?? matches[0]
    if (item) return { ...selection, staged: staged(item) && (!working(item) || selection.staged) }
  }
  const change = repo.changes.find((c) => c.conflict) ?? repo.changes.find(working) ?? repo.changes[0]
  if (change) return { action: 'diff', path: change.path, staged: !working(change) && staged(change) }
  if (repo.history.length) return { action: 'show', hash: repo.history[0].hash }
}

type Props = {
  dir: LocalDirectory
  repo: Repository
  busy: boolean
  blocked: boolean
  run: (req: Request) => Promise<boolean>
  recordRevision: (hash: string) => void
}

export function Changes({ dir, repo, busy, blocked, run, recordRevision }: Props) {
  const [message, setMessage] = useState(() => currentView(dir.binding).message)
  const [split, setSplit] = useState(() => currentView(dir.binding).split)
  const [selected, select] = useState<Selection | undefined>(() => currentView(dir.binding).selected)
  useEffect(() => {
    saveView(dir.binding, { message, split, selected })
  }, [dir.binding, message, split, selected])
  const selection = useMemo(() => selectedItem(repo, selected), [repo, selected])
  const disabled = blocked || busy
  const index = repo.changes.filter(staged)
  const changes = repo.changes.filter(working)
  const conflicts = repo.changes.filter((c) => c.conflict)
  const stageAction = (undo: boolean, path?: string) => (
    <ToolbarIcon
      label={(undo ? '取消暂存' : '暂存') + (path ? ' · ' + path : '全部更改')}
      onClick={() => void run({ action: undo ? 'unstage' : 'stage', path })}
      disabled={disabled}
    >
      {undo ? <Minus /> : <Plus />}
    </ToolbarIcon>
  )
  function rows(files: Change[], undo: boolean) {
    return files.map((c) => {
      const code = c.conflict ? 'U' : undo ? c.index : c.worktree
      const selected = selection?.action === 'diff' && selection.path === c.path && selection.staged === undo
      const slash = c.path.lastIndexOf('/')
      const status = c.submodule ? '嵌套仓库' : (codes[code] ?? code)
      return (
        <div key={c.path} className="git-entry row" data-selected={selected}>
          <ToolbarText
            className="fill git-item"
            title={c.path}
            aria-label={(undo ? '已暂存' : '工作区') + ' · ' + status + ' · ' + c.path}
            aria-pressed={selected}
            onClick={(e) => {
              // WebKit does not focus a button on pointer click. Arrow navigation
              // should start from the row whose diff is now visible.
              e.currentTarget.focus({ preventScroll: true })
              select({ action: 'diff', path: c.path, staged: undo })
            }}
          >
            <File className="muted" />
            <span className="cut">{c.path.slice(slash + 1)}</span>
            {slash > 0 && <span className="cut muted git-location">{c.path.slice(0, slash)}</span>}
            <span className="git-status" data-code={code}>
              {code === '?' ? 'U' : c.conflict ? '!' : code}
            </span>
          </ToolbarText>
          {!c.conflict && !c.submodule && stageAction(undo, c.path)}
        </div>
      )
    })
  }
  return (
    <div className="git-body">
      <div className="git-list scroller">
        <form
          className="git-commit"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await run({ action: 'commit', message })) setMessage('')
          }}
        >
          <textarea
            className="field"
            rows={2}
            maxLength={4000}
            aria-label="提交说明"
            placeholder="提交说明"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={busy}
          />
          <button
            className="btn primary"
            disabled={disabled || !message.trim() || !index.length || !repo.branch}
          >
            <Check />
            提交{index.length ? ' (' + index.length + ')' : ''}
          </button>
        </form>
        <div onKeyDown={navigate}>
          <Group name="合并冲突" count={conflicts.length}>
            {rows(conflicts, false)}
          </Group>
          <Group name="已暂存的更改" count={index.length} action={stageAction(true)}>
            {rows(index, true)}
          </Group>
          <Group name="更改" count={changes.length} action={stageAction(false)}>
            {rows(changes, false)}
          </Group>
          {!repo.changes.length && (
            <p className="muted git-clean">
              <Check />
              工作区干净
            </p>
          )}
          <Group name="提交历史" count={repo.history.length}>
            {repo.history.map((item) => (
              <ToolbarText
                className="git-history git-item"
                key={item.hash}
                title={item.subject}
                aria-pressed={selection?.action === 'show' && selection.hash === item.hash}
                onClick={(e) => {
                  e.currentTarget.focus({ preventScroll: true })
                  select({ action: 'show', hash: item.hash })
                }}
              >
                <GitCommitHorizontal />
                <span className="fill cut">
                  <span className="cut">{item.subject}</span>
                  <span className="muted cut">
                    {item.hash.slice(0, 8)} · {item.author} ·{' '}
                    {new Date(item.time * 1000).toLocaleDateString()}
                  </span>
                </span>
              </ToolbarText>
            ))}
          </Group>
        </div>
      </div>
      {selection ? (
        <GitDiff
          key={repo.revision + JSON.stringify(selection)}
          {...{ dir, repo, selection, split, recordRevision }}
          toggle={() => setSplit(!split)}
        />
      ) : (
        <div className="empty">将文件放入代码目录，刷新后即可暂存并提交。</div>
      )}
    </div>
  )
}
