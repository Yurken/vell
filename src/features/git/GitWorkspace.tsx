import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CloudDownload,
  Cloud,
  FolderGit2,
  FolderOpen,
  FolderSync,
  GitBranch,
  GitBranchPlus,
  RefreshCw,
  Terminal,
  Unlink,
} from 'lucide-react'
import type { Project } from '../../shared/model'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { TaskPanel, Title, WarningNote } from '../../shared/ui'
import { useLatest } from '../../shared/useLatest'
import { askOnce } from '../actions/approval'
import type { RunInput } from '../experiments/shared'
import { useExperimentDirectory, type LocalDirectory } from '../experiments/useExperimentDirectory'
import { Changes } from './Changes'
import {
  branchLabel,
  operations,
  reviewFields,
  runGit,
  snapshot,
  subscribe,
  type GitAction,
  type Request,
} from './repository'
import './git.css'

type Form = 'createBranch' | 'clone' | 'addRemote'
type Props = { project: Project; record: (run: RunInput) => void }
type Directory = ReturnType<typeof useExperimentDirectory>

export default function GitWorkspace(props: Props) {
  const local = useExperimentDirectory(props.project.id)
  if (local.directory)
    return <BoundWorkspace key={local.directory.binding} {...props} local={local} dir={local.directory} />
  return (
    <div className="page git-page">
      <Title>Git 仓库</Title>
      {local.busy ? (
        <div role="status" className="muted">
          正在读取目录关联…
        </div>
      ) : local.desktop ? (
        <div className="git-setup">
          <h2>选择本机代码目录</h2>
          <p className="hint">
            选择仓库根目录，或在所选文件夹初始化仓库。<strong>克隆仓库需要空目录。</strong>
            Codex 和实验也使用此目录。
          </p>
          <button className="btn primary" onClick={() => void local.perform('bind')}>
            <FolderGit2 />
            关联本机代码目录
          </button>
        </div>
      ) : (
        <p className="hint">请在 Vell 桌面端关联本机代码目录，使用已安装的 Git 管理仓库。</p>
      )}
      {local.error && (
        <p className="red" role="alert">
          {local.error}
        </p>
      )}
    </div>
  )
}

function BoundWorkspace({ project, local, dir, record }: Props & { local: Directory; dir: LocalDirectory }) {
  const repo = useSyncExternalStore(subscribe, () => snapshot(dir.binding))
  const [pending, setPending] = useState<GitAction>()
  const [error, setError] = useState('')
  const [form, setForm] = useState<Form>()
  const [value, setValue] = useState('')
  const controller = useRef(new AbortController())
  const running = useRef(false)
  const busy = local.busy || !!pending
  const blocked = !!repo?.operation || !!repo?.changes.some((c) => c.conflict)

  async function run(req: Request) {
    if (running.current || local.busy) return false
    running.current = true
    setError('')
    const { signal } = controller.current
    const guard = () => {
      signal.throwIfAborted()
      if (document.documentElement.dataset.vellLocked) throw Error('工作区已锁定。')
    }
    try {
      if (
        ['fetch', 'pull', 'push', 'init', 'switchBranch', 'commit'].includes(req.action) ||
        ((req.action === 'stage' || req.action === 'unstage') && !req.path)
      ) {
        const [title, description, button] = operations[req.action]
        const approved = await askOnce(
          {
            origin: 'Git 仓库',
            projectId: project.id,
            project: project.name,
            title,
            description,
            button,
            fields: reviewFields(dir, req, repo),
          },
          signal,
        )
        if (!approved) return false
      }
      setPending(req.action)
      const result = await runGit(dir, req, repo?.revision, guard)
      if ('warning' in result) setError(result.warning)
      return true
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : '操作失败，请刷新仓库状态。')
      return false
    } finally {
      running.current = false
      setPending(undefined)
    }
  }

  const refresh = useLatest(() => {
    if (repo && !form && !document.querySelector('dialog[open]')) void run({ action: 'status' })
  })
  useEffect(() => {
    controller.current = new AbortController()
    const focus = () => refresh.current()
    const timer = window.setTimeout(focus, 0)
    window.addEventListener('focus', focus)
    window.addEventListener('vell-code-change', focus)
    return () => {
      controller.current.abort()
      window.clearTimeout(timer)
      window.removeEventListener('focus', focus)
      window.removeEventListener('vell-code-change', focus)
    }
  }, [refresh])

  function edit(type?: Form) {
    if (busy) return
    setError('')
    setValue('')
    setForm(type)
  }
  const remote = repo?.remote
  const canSync = !busy && !blocked && !!repo?.head && !!repo.branch
  const actions = (
    <>
      <ToolbarText
        className="ghost git-folder"
        title={dir.name}
        aria-label={'打开本机目录 · ' + dir.name}
        onClick={() => void local.perform('files')}
        disabled={busy}
      >
        <FolderOpen />
        <span className="cut">{dir.name}</span>
      </ToolbarText>
      <ToolbarIcon label="打开终端" disabled={busy} onClick={() => void local.perform('terminal')}>
        <Terminal />
      </ToolbarIcon>
      <ToolbarIcon label="更换关联目录" disabled={busy} onClick={() => void local.perform('bind')}>
        <FolderSync />
      </ToolbarIcon>
      {!dir.automatic && (
        <ToolbarIcon label="解除目录关联" disabled={busy} onClick={() => void local.perform('forget')}>
          <Unlink />
        </ToolbarIcon>
      )}
      {repo && (
        <ToolbarIcon label="刷新仓库" disabled={busy} onClick={() => void run({ action: 'status' })}>
          <RefreshCw />
        </ToolbarIcon>
      )}
    </>
  )
  return (
    <div className="page git-page" aria-busy={busy}>
      <Title actions={actions}>Git 仓库</Title>
      {local.error && (
        <p className="git-warning red" role="alert">
          {local.error}
        </p>
      )}
      {!form && error && (
        <p className="git-warning red" role="alert">
          {error}
        </p>
      )}
      {!form && pending && (
        <span className="muted git-progress" role="status">
          {operations[pending][0]}…
        </span>
      )}
      {!repo ? (
        <div className="git-setup">
          <h2>在「{dir.name}」中使用 Git</h2>
          <div className="field-group">
            <p className="hint">Codex 和实验也使用此目录。</p>
            <WarningNote title="仅打开你信任的代码目录。">Git 可能运行仓库配置的程序或钩子。</WarningNote>
          </div>
          <button className="btn primary" disabled={busy} onClick={() => void run({ action: 'status' })}>
            <FolderGit2 />
            信任并打开
          </button>
        </div>
      ) : !repo.initialized ? (
        <div className="git-setup">
          <h2>当前目录没有 Git 仓库</h2>
          <div className="row wrap">
            <button className="btn primary" disabled={busy} onClick={() => void run({ action: 'init' })}>
              初始化仓库
            </button>
            {repo.empty && (
              <button className="btn" disabled={busy} onClick={() => edit('clone')}>
                克隆仓库
              </button>
            )}
          </div>
          {!repo.empty && <p className="hint">克隆仓库需要空目录。可在右上角更换关联目录。</p>}
        </div>
      ) : (
        <>
          <div className="git-toolbar row wrap">
            <div className="git-branch row">
              <GitBranch />
              <select
                aria-label="本地分支"
                value={repo.branch}
                disabled={busy || blocked}
                onChange={(e) => void run({ action: 'switchBranch', branch: e.target.value })}
              >
                {!repo.branches.includes(repo.branch) && (
                  <option value={repo.branch}>{branchLabel(repo)}</option>
                )}
                {repo.branches.map((branch) => (
                  <option key={branch}>{branch}</option>
                ))}
              </select>
              <ToolbarIcon
                label="新建分支"
                disabled={busy || blocked || !repo.head}
                onClick={() => edit('createBranch')}
              >
                <GitBranchPlus />
              </ToolbarIcon>
            </div>
            {remote ? (
              <div className="git-remote row">
                <span className="muted cut">{repo.upstream || remote.name + ' · 未跟踪'}</span>
                <ToolbarIcon
                  label="抓取远程更改"
                  disabled={busy || blocked || !remote.fetchUrl}
                  onClick={() => void run({ action: 'fetch' })}
                >
                  <CloudDownload />
                </ToolbarIcon>
                <ToolbarIcon
                  label="拉取远程更改"
                  title={'拉取远程更改 · 落后 ' + repo.behind}
                  count={repo.behind}
                  disabled={!canSync || !remote.fetchUrl}
                  onClick={() => void run({ action: 'pull' })}
                >
                  <ArrowDown />
                </ToolbarIcon>
                <ToolbarIcon
                  label="推送当前分支"
                  title={'推送当前分支 · 领先 ' + repo.ahead}
                  count={repo.ahead}
                  disabled={!canSync || !remote.pushUrl}
                  onClick={() => void run({ action: 'push' })}
                >
                  <ArrowUp />
                </ToolbarIcon>
              </div>
            ) : (
              <button className="ghost" disabled={busy || blocked} onClick={() => edit('addRemote')}>
                <Cloud />
                添加远程仓库
              </button>
            )}
          </div>
          {remote && (!remote.fetchUrl || !remote.pushUrl) && (
            <div className="git-warning">
              <WarningNote title="部分远程地址不可用。">
                请在终端检查 HTTPS 或 SSH 配置，移除网址中的凭据。
              </WarningNote>
            </div>
          )}
          {blocked && (
            <p className="red git-warning" role="alert">
              {repo.operation ? repo.operation + '尚未结束' : '存在合并冲突'}，请先在终端处理后刷新。
            </p>
          )}
          {!repo.branch && (
            <p className="hint git-warning">
              <strong>当前 HEAD 已分离。</strong>请先新建或切换到本地分支。
            </p>
          )}
          <Changes
            {...{ dir, repo, busy, blocked, run }}
            recordRevision={(revision) =>
              record({ name: '', status: '计划中', config: '', result: '', log: '', revision })
            }
          />
        </>
      )}
      {form && (
        <TaskPanel compact title={operations[form][0]} onClose={() => edit()}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const ok = await run(
                form === 'createBranch'
                  ? { action: form, branch: value.trim() }
                  : { action: form, url: value.trim() },
              )
              if (ok) setForm(undefined)
            }}
          >
            <p className="hint">{operations[form][1]}</p>
            <label>
              {form === 'createBranch' ? '分支名' : 'HTTPS 仓库地址'}
              <input
                data-focus
                className="field"
                value={value}
                disabled={busy}
                autoComplete="off"
                maxLength={form === 'createBranch' ? 240 : 2048}
                placeholder={
                  form === 'createBranch' ? 'experiment/baseline' : 'https://github.com/group/repo.git'
                }
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="red">
                {error}
              </p>
            )}
            <div className="actions">
              <button className="btn" type="button" disabled={busy} onClick={() => edit()}>
                取消
              </button>
              <button className="btn primary" disabled={busy || !value.trim()}>
                {busy ? '正在执行…' : operations[form][2]}
              </button>
            </div>
          </form>
        </TaskPanel>
      )}
    </div>
  )
}
