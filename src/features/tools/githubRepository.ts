import type { Run } from '../../shared/model'
import type { RunInput } from '../experiments/shared'

export type GithubRepository = { name: string; url: string; key: string }
type Result = { name: string; url: string; description: string }
export type GithubRow = GithubRepository & { runs: Run[]; description?: string }

// Account and navigation routes can have the same shape as a repository URL.
// Keep the exclusions in src-tauri/src/web_clip.rs even for links opened in a browser.
const reserved = new Set([
  'account',
  'apps',
  'auth',
  'codespaces',
  'contact',
  'dashboard',
  'enterprise',
  'enterprises',
  'features',
  'gist',
  'issues',
  'join',
  'login',
  'logout',
  'marketplace',
  'new',
  'notifications',
  'oauth',
  'organizations',
  'orgs',
  'password_reset',
  'pulls',
  'search',
  'security',
  'sessions',
  'settings',
  'signup',
  'sponsors',
  'users',
  'collections',
  'explore',
  'topics',
  'trending',
])

// Run.repository also holds local directories. Only the explicit GitHub field
// accepts owner/repo shorthand. Validate the raw path before any URL normalization.
export function githubRepository(raw?: string, shorthand = false): GithubRepository | undefined {
  if (!raw || raw.length > 2048 || /\p{Cc}/u.test(raw)) return
  const [path] = raw.trim().split(/[?#]/, 1)
  const match =
    /^https:\/\/github\.com(?::443)?\/([^/]+)\/([^/]+)\/?$/i.exec(path) ??
    (shorthand ? /^(?:github\.com\/)?([^/]+)\/([^/]+)\/?$/i.exec(path) : null)
  if (!match) return
  const owner = match[1]
  const repo = match[2].replace(/\.git$/i, '')
  if (
    !/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(owner) ||
    owner.includes('--') ||
    reserved.has(owner.toLowerCase()) ||
    !/^[a-z0-9_.-]{1,100}$/i.test(repo) ||
    /^\.+$/.test(repo) ||
    /\.git$/i.test(repo)
  )
    return
  const name = owner + '/' + repo
  return { name, key: name.toLowerCase(), url: 'https://github.com/' + name }
}

export function githubInput(raw: string) {
  const term = raw.trim()
  if (!term) return { kind: 'empty' as const }
  const repo = githubRepository(raw, true)
  if (repo) return { kind: 'repository' as const, repo }
  // Never pass an unrecognized address, file path or credential to the search endpoint.
  if (
    /[/\\@?=%]|\p{Cc}/u.test(raw) ||
    /^(?:data:|file:|https?:|javascript:|ssh:|git:|github\.com\b)|\b(?:gh[pousr]_|github_pat_)/i.test(term) ||
    /^[a-z]:/i.test(term)
  )
    return { kind: 'invalid' as const, error: '请填写 GitHub 仓库主页地址或 owner/repo。' }
  if (term.length > 160) return { kind: 'invalid' as const, error: '检索词不能超过 160 个字符。' }
  return { kind: 'query' as const, term }
}

export function projectRepositories(runs: Run[]) {
  const rows = new Map<string, GithubRow>()
  for (const run of runs) {
    const repo = githubRepository(run.repository)
    if (!repo) continue
    const row = rows.get(repo.key)
    if (row) row.runs.push(run)
    else rows.set(repo.key, { ...repo, runs: [run] })
  }
  return rows
}

export function githubRows(
  local: Map<string, GithubRow>,
  input: ReturnType<typeof githubInput>,
  results: Result[],
): GithubRow[] {
  if (input.kind === 'invalid') return []
  if (input.kind === 'repository') return [local.get(input.repo.key) ?? { ...input.repo, runs: [] }]
  if (input.kind === 'empty') return [...local.values()]
  const rows = new Map<string, GithubRow>()
  const term = input.term.toLowerCase()
  for (const row of local.values()) {
    if (row.key.includes(term) || row.runs.some((r) => r.name.toLowerCase().includes(term)))
      rows.set(row.key, row)
  }
  for (const result of results) {
    const repo = githubRepository(result.url)
    if (!repo || repo.name !== result.name) continue
    const description = typeof result.description === 'string' ? result.description.trim() : ''
    rows.set(repo.key, { ...repo, description, runs: local.get(repo.key)?.runs ?? [] })
  }
  return [...rows.values()]
}

export function githubRecord(repo: GithubRepository, planning: boolean): RunInput {
  return {
    name: repo.name,
    repository: repo.url,
    config: '',
    log: '',
    result: '',
    ...(planning && { status: '计划中' as const }),
  }
}
