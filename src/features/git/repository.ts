import { invoke } from '@tauri-apps/api/core'
import type { LocalDirectory } from '../experiments/useExperimentDirectory'

export type Change = {
  path: string
  original: string | null
  index: string
  worktree: string
  conflict: boolean
  submodule: boolean
}
export type Commit = { hash: string; author: string; subject: string; time: number }
export type Repository = {
  initialized: boolean
  empty: boolean
  revision: string
  head: string
  branch: string
  upstream: string
  ahead: number
  behind: number
  operation: string | null
  branches: string[]
  changes: Change[]
  history: Commit[]
  remote: { name: string; branch: string; fetchUrl: string | null; pushUrl: string | null } | null
}
export type Selection = { action: 'diff'; path: string; staged: boolean } | { action: 'show'; hash: string }
export type Request =
  | Selection
  | { action: 'status' | 'init' | 'fetch' | 'pull' | 'push' }
  | { action: 'clone' | 'addRemote'; url: string }
  | { action: 'stage' | 'unstage'; path?: string }
  | { action: 'commit'; message: string }
  | { action: 'createBranch' | 'switchBranch'; branch: string }
export type GitAction = Request['action']
type Reply = { repository: Repository } | { patch: string } | { warning: string }

export const operations = {
  status: [
    '查看 Git 仓库',
    '读取当前分支、远程跟踪状态、改动路径、本地分支和最近 30 次提交。仅打开可信的代码目录，Git 可能运行本机配置的程序。',
    '允许查看',
  ],
  init: ['初始化 Git 仓库', '在关联目录创建 main 分支，不自动暂存或提交文件。', '初始化'],
  clone: ['克隆 Git 仓库', '从指定 HTTPS 地址下载仓库并检出到关联的空目录。', '克隆'],
  diff: ['查看 Git 文件差异', '读取一个文件的工作区或已暂存差异，可能包含源代码。', '允许读取并发送'],
  show: [
    '查看 Git 提交差异',
    '按最近提交列表中的完整 hash 读取差异，可能包含多个文件的源代码。',
    '允许读取并发送',
  ],
  stage: ['暂存更改', '将所列文件的当前更改加入 Git 暂存区。', '暂存'],
  unstage: ['取消暂存', '取消所列文件的暂存，保留工作区更改。', '取消暂存'],
  commit: ['提交暂存的更改', '创建本地提交，仅包含已暂存的内容。', '提交'],
  createBranch: ['新建分支', '从当前提交创建并切换到新的本地分支。', '新建并切换'],
  switchBranch: ['切换分支', '检出所选本地分支并更新工作区文件。需要干净的工作区。', '切换'],
  addRemote: ['添加远程仓库', '将 HTTPS 地址保存为 origin，不会上传代码。', '添加'],
  fetch: ['抓取远程更改', '下载远端提交并更新跟踪分支，保留工作区文件。', '抓取'],
  pull: ['拉取远程更改', '下载远端提交并更新工作区文件。仅允许快进，分支分叉时停止。', '拉取'],
  push: ['推送当前分支', '将当前分支的本地提交和相关文件上传至远程仓库，首次推送会设置上游分支。', '推送'],
} satisfies Record<GitAction, [string, string, string]>

export const staged = (c: Change) => !c.conflict && c.index !== '.'
export const working = (c: Change) => !c.conflict && c.worktree !== '.'
export const branchLabel = (r: Repository) => r.branch || '分离的 HEAD · ' + r.head.slice(0, 8)

export function reviewFields(dir: LocalDirectory, req: Request, repo?: Repository) {
  const fields: [string, string][] = [['代码目录', dir.name]]
  if (repo?.initialized) fields.push(['当前分支', branchLabel(repo)])
  if ('branch' in req) fields.push(['目标分支', req.branch])
  if ('url' in req) fields.push(['仓库地址', req.url])
  if ('message' in req) fields.push(['提交说明', req.message])
  if (req.action === 'diff') fields.push([req.staged ? '已暂存' : '工作区', req.path])
  if (req.action === 'show') fields.push(['提交', req.hash])
  if (repo && (req.action === 'stage' || req.action === 'unstage' || req.action === 'commit')) {
    const files = repo.changes.filter(req.action === 'stage' ? working : staged)
    const file = 'path' in req ? req.path : undefined
    const paths = file ? [file] : files.map((c) => (c.original ? c.original + ' → ' + c.path : c.path))
    fields.push(['文件（' + paths.length + '）', paths.join('\n')])
  }
  if (repo?.remote && ['push', 'pull', 'fetch'].includes(req.action)) {
    const remote = repo.remote
    fields.push(
      ['远程仓库', remote.name],
      ['地址', (req.action === 'push' ? remote.pushUrl : remote.fetchUrl) ?? '地址不可用'],
    )
    if (req.action !== 'fetch') fields.push(['远程分支', remote.branch])
    if (req.action === 'push') fields.push(['推送至提交', repo.head])
  }
  return fields
}

// One in-memory view per native binding. Approvals, the page and tools all refer
// to the same revision. Never store file names, diffs or grants in the project.
const reports = new Map<string, Repository>()
type View = { message: string; selected?: Selection; split: boolean }
const views = new Map<string, View>()
export function currentView(binding: string): View {
  return views.get(binding) ?? { message: '', split: false }
}
export function saveView(binding: string, view: View) {
  if (reports.has(binding)) views.set(binding, view)
}
const listeners = new Set<() => void>()
export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function snapshot(binding: string) {
  return reports.get(binding)
}
export function clearRepository(binding?: string) {
  if (binding) {
    reports.delete(binding)
    views.delete(binding)
  } else {
    reports.clear()
    views.clear()
  }
  for (const listener of listeners) listener()
}
if (typeof window !== 'undefined') window.addEventListener('vell-cover', () => clearRepository())

export async function runGit(
  dir: LocalDirectory,
  request: Request,
  revision?: string,
  guard: () => void = () => {},
) {
  guard()
  if (request.action !== 'status' && (!revision || revision !== snapshot(dir.binding)?.revision))
    throw Error('仓库状态已变化，请先刷新或调用 vell_git_status。')
  let reply: Reply
  try {
    reply = await invoke<Reply>('git_repository', {
      projectId: dir.projectId,
      binding: dir.binding,
      revision: revision ?? null,
      request,
    })
  } catch (error) {
    throw Error(typeof error === 'string' ? error : 'Git 操作未完成，请刷新后核对。')
  }
  guard()
  if ('repository' in reply) {
    reports.set(dir.binding, reply.repository)
    for (const listener of listeners) listener()
  } else if ('warning' in reply) clearRepository(dir.binding)
  return reply
}
