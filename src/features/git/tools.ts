import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Project } from '../../shared/model'
import type { Ask } from '../actions/approval'
import type { DesktopTool } from '../actions/desktop'
import { safe } from '../actions/aliases'
import { chunk } from '../assistant/projectTools'
import type { LocalDirectory } from '../experiments/useExperimentDirectory'
import { validPath } from '../experiments/snapshotData'
import { offset, string, tool, validate, type Args } from '../mcp/access'
import {
  operations,
  reviewFields,
  runGit,
  snapshot,
  staged,
  working,
  type GitAction,
  type Repository,
  type Request,
} from './repository'

const revision = { ...string, minLength: 64, maxLength: 64, description: '上一次 Git 操作返回的 revision' }
const path = { ...string, maxLength: 4096, description: '从更改列表选择相对路径' }
const branch = { ...string, maxLength: 240 }
const url = { ...string, maxLength: 2048 }
function git(action: GitAction, fields: Args = {}, required = Object.keys(fields)): DesktopTool {
  const [title, description, button] = operations[action]
  const name = 'git_' + action.replace(/[A-Z]/g, (letter) => '_' + letter.toLowerCase())
  const needsRevision = action !== 'status'
  return {
    ...tool(
      name,
      description +
        (action === 'stage' || action === 'unstage' ? '省略 path 时处理整组文件。' : '') +
        (needsRevision
          ? ' 使用 vell_git_status 或上次操作返回的 revision。'
          : ' 返回 revision 供下次 Git 操作使用。登记实验时用 head 或 history[].hash 作为 vell_save_run 的 revision。') +
        '需本机确认。',
      { projectId: string, ...(needsRevision && { revision }), ...fields },
      ['projectId', ...(needsRevision ? ['revision'] : []), ...required],
    ),
    git: action,
    title,
    button,
  }
}

export const gitTools = [
  git('status', { offset }, []),
  git('init'),
  git('clone', { url }),
  git('diff', { path, staged: { type: 'boolean' }, offset }, ['path', 'staged']),
  git('show', { hash: { ...string, maxLength: 64 }, offset }, ['hash']),
  git('stage', { path }, []),
  git('unstage', { path }, []),
  git('commit', { message: { ...string, maxLength: 4000 } }),
  git('createBranch', { branch }),
  git('switchBranch', { branch }),
  git('addRemote', { url }),
  git('fetch'),
  git('pull'),
  git('push'),
]

function summary(r: Repository, start: number, details: boolean) {
  const { initialized, empty, revision, head, branch, upstream, ahead, behind, operation, remote } = r
  const end = start + 20
  const state = {
    status: 'completed',
    initialized,
    empty,
    revision,
    head,
    branch,
    upstream,
    ahead,
    behind,
    operation,
    remote: remote && { name: remote.name, branch: remote.branch },
    total: r.changes.length,
    staged: r.changes.filter(staged).length,
    conflicts: r.changes.filter((c) => c.conflict).length,
    ...(details && {
      changes: r.changes.slice(start, end).map(({ path, original, ...change }) => ({
        ...change,
        path: validPath(path) ? path : '[已隐藏路径]',
        original: original && (validPath(original) ? original : '[已隐藏路径]'),
      })),
      history: r.history
        .slice(start, end)
        .map(({ hash, subject, time }) => ({ hash, subject: subject.slice(0, 150), time })),
      branches: r.branches.slice(start, end),
      nextOffset: end < Math.max(r.changes.length, r.history.length, r.branches.length) ? end : null,
    }),
  }
  return JSON.parse(JSON.stringify(state, (_, v) => (typeof v === 'string' ? safe(v) : v)))
}

// Only share code paths covered by the existing snapshot policy. Git can quote
// unusual names, so fail closed on any unrecognised header in a historical patch.
function sharedPatch(patch: string) {
  for (const line of patch.split('\n')) {
    if (!line.startsWith('diff ')) continue
    const header = /^diff --git a\/(.+) b\/(.+)$/u.exec(line)
    if (!header || !validPath(header[1]) || !validPath(header[2]))
      throw Error('差异包含受保护或不支持的路径，请在 Git 仓库页面本地查看。')
  }
  return safe(patch)
}

export async function gitToolRequest(
  p: Project,
  spec: DesktopTool,
  args: Args,
  origin: string,
  guard: () => void,
  ask: Ask,
  signal: AbortSignal,
) {
  validate(spec.inputSchema, args)
  if (!spec.git || p.id !== args.projectId) throw Error('请先打开授权项目。')
  if (!isTauri()) throw Error('请在 Vell 桌面端使用 Git。')
  const { projectId, revision, offset, ...fields } = args
  const request = { action: spec.git, ...fields } as Request
  guard()
  const binding = await invoke<Omit<LocalDirectory, 'projectId'> | null>('experiment_directory', {
    projectId,
  })
  guard()
  if (!binding)
    return {
      status: 'interactive',
      message: '请先用 vell_codex 的 workspace 操作准备当前项目代码目录，或在 Vell 打开「Git 仓库」。',
    }
  const dir = { ...binding, projectId: p.id }
  const repo = snapshot(dir.binding)
  if (spec.git !== 'status' && (!repo || repo.revision !== revision))
    throw Error('仓库或授权已变化，请先调用 vell_git_status。')
  if ('path' in request && request.path) {
    const index = request.action === 'unstage' || (request.action === 'diff' && request.staged)
    const change = repo?.changes.find(
      (item) => item.path === request.path && (index ? staged(item) : working(item) || item.conflict),
    )
    if (!change || !validPath(change.path) || (change.original && !validPath(change.original)))
      throw Error('请选择更改列表中允许分享的代码文件。')
  }
  if (request.action === 'show' && !repo?.history.some((commit) => commit.hash === request.hash))
    throw Error('请选择最近提交列表中的完整 hash。')
  if (request.action === 'switchBranch' && !repo?.branches.includes(request.branch))
    throw Error('请选择已存在的本地分支。')
  if (
    'url' in request &&
    (!request.url.startsWith('https://') || /[@?#\s]/.test(request.url) || safe(request.url) !== request.url)
  )
    throw Error('请使用不含凭据的 HTTPS 仓库地址。')
  const sharing =
    request.action === 'diff' || request.action === 'show'
      ? '将差异内容发送给请求方。'
      : request.action === 'status'
        ? '将分支、改动路径和提交摘要发送给请求方。'
        : '将执行结果和分支状态返回给请求方。'
  const decision = await ask(
    {
      projectId: p.id,
      project: p.name,
      origin,
      title: spec.title,
      button: spec.button,
      description: operations[spec.git][1] + sharing,
      fields: reviewFields(dir, request, repo),
    },
    signal,
  )
  if (!decision) return { status: 'cancelled', message: '用户已取消，请勿重试。' }
  guard()
  const reply = await runGit(dir, request, revision as string | undefined, guard)
  if ('warning' in reply) return { status: 'completed', warning: reply.warning }
  if ('patch' in reply)
    return { status: 'completed', revision, ...chunk(sharedPatch(reply.patch), Number(offset ?? 0)) }
  return summary(reply.repository, Number(offset ?? 0), spec.git === 'status')
}
